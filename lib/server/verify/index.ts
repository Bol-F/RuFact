import "server-only";
import { Redis } from "@upstash/redis";
import { after } from "next/server";
import { detectTextLanguage } from "../../text-language";
import type { ClaimFinding } from "../../verify/finding";
import { readVerifyFlags } from "../../verify/flags";
import { resolveAnalysis } from "../analysis-routing";
import { withoutSession } from "#src/modules/account/server/session.ts";
import { limitVisitor } from "#src/modules/account/server/visitor-limits.ts";
import { redisCredentials, rateLimitIdentifier, rateLimitVerificationResult } from "../rate-limit";
import { checkSources } from "../source-check";
import { handleCheck, type CheckStore } from "./http";

/** The function is cut at 30 s. The same window as the website's check (`src/app/api/analyze/route.ts`). */
const WINDOW_MS = 27_000;

export async function checkEndpoint(request: Request, id?: string) {
  const flags = readVerifyFlags(process.env);
  const credentials = redisCredentials();
  if (!flags.apiEnabled || flags.production || !credentials ||
      (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview")) {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const redis = new Redis({ ...credentials, retry: false, signal: () => AbortSignal.timeout(2500) });
  const store: CheckStore = {
    get: <T>(key: string) => redis.get<T>(key),
    async put(key, value, ttl, onlyNew) {
      if (ttl <= 0) return false;
      return !!await redis.set(key, value, onlyNew ? { nx: true, ex: ttl } : { ex: ttl });
    },
  };
  let account: number | null = null;
  return handleCheck(request, {
    flags, store, windowMs: WINDOW_MS,
    namespace: `${process.env.RATE_LIMIT_NAMESPACE || "rufact"}:v2`,
    secret: process.env.RATE_LIMIT_HASH_SECRET?.trim() ?? "",
    identity: await rateLimitIdentifier(request) ?? "",
    retain: promise => after(() => promise),
    async limit(scope) {
      if (scope === "result") return rateLimitVerificationResult(request);
      const limit = await limitVisitor(request, "analyze");
      account = limit.account;
      return limit;
    },
    async check(text, { signal, withinMs }) {
      const deadlineAt = performance.now() + withinMs;
      const language = detectTextLanguage(text);
      let findings: readonly ClaimFinding[] = [];
      // As on the website: a sign-in that does not count, or whose day is used up, gets the free limits.
      const visitor = account === null ? withoutSession(request) : request;
      // The same steps as the website: the calculator, the official tables, then one source check. No wording model.
      const analysis = await resolveAnalysis({ text, locale: language === "unknown" ? "uz" : language, useGemini: true, mlConfigured: false }, {
        requestMl: async () => ({ ok: false }),
        getAssessment: (text, locale, inputLanguage, topic = "general") =>
          checkSources(visitor, { text, locale, inputLanguage, topic, signal }, { deadlineAt, route: "api", findings: found => { findings = found; } }),
      });
      return { analysis, findings: [...findings] };
    },
  }, id);
}
