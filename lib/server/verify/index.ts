import "server-only";
import { Redis } from "@upstash/redis";
import { after } from "next/server";
import histories from "../../../data/facts/histories.json";
import { readVerifyFlags } from "../../verify/flags";
import { timingFor } from "../../verify/timing";
import { configuredModel, isGeminiReviewConfigured } from "../gemini-review";
import { redisCredentials, rateLimitAnalysisRequest, rateLimitVerificationResult, rateLimitVerificationSearch,
  reserveVerificationCredit, verificationClient } from "../rate-limit";
import { handleCheck, type CheckStore } from "./http";
import { createProviders } from "./providers";

export function verificationRuntime(duration: number) {
  const flags = readVerifyFlags(process.env);
  if (!flags.v5Enabled || flags.production ||
      (process.env.NODE_ENV === "production" && process.env.VERCEL_ENV !== "preview")) return null;
  const credentials = redisCredentials();
  if (!credentials || !isGeminiReviewConfigured()) return null;
  const redis = new Redis({ ...credentials, retry: false, signal: () => AbortSignal.timeout(2500) });
  const store: CheckStore = {
    get: <T>(key: string) => redis.get<T>(key),
    async put(key, value, ttl, onlyNew) {
      if (ttl <= 0) return false;
      return !!await redis.set(key, value, onlyNew ? { nx: true, ex: ttl } : { ex: ttl });
    },
    async count(key, ttl) {
      return Number(await redis.eval("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end; return n", [key], [ttl]));
    },
  };
  const timing = timingFor(duration);
  const namespace = (process.env.RATE_LIMIT_NAMESPACE || "rufact") + ":v5";
  const providers = createProviders({ tavilyKey: process.env.TAVILY_API_KEY!.trim(), geminiKey: process.env.GEMINI_API_KEY!.trim(),
    model: configuredModel(), extractSeconds: timing.tavilyExtractTimeoutSeconds });
  return { flags, store, providers, timing, namespace, histories };
}

export function checkEndpoint(request: Request, duration: number, id?: string) {
  const runtime = verificationRuntime(duration);
  if (!runtime) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return handleCheck(request, { ...runtime, secret: process.env.RATE_LIMIT_HASH_SECRET?.trim() ?? "",
    identity: verificationClient(request) ?? "", retain: promise => after(() => promise),
    limit: scope => ({
      analyze: rateLimitAnalysisRequest, result: rateLimitVerificationResult,
      internet: rateLimitVerificationSearch, credit: reserveVerificationCredit,
    })[scope](request),
  }, id);
}
