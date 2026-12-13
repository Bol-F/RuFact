import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { VerificationResultV5 } from "../../verify/contract.ts";
import { coverageLine } from "../../verify/coverage.ts";
import type { FactHistory } from "../../verify/facts.ts";
import type { VerifyFlags } from "../../verify/flags.ts";
import { deadlinesFor, type TimingProfile } from "../../verify/timing.ts";
import { BodyTooLargeError, readBoundedText } from "../bounded-text.ts";
import { verify } from "./pipeline.ts";
import type { VerifyProviders } from "./providers.ts";

interface Limit { allowed: boolean; configured: boolean }
export interface CheckStore {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: object, ttl: number, onlyNew?: boolean): Promise<boolean>;
  count(key: string, ttl: number): Promise<number>;
}
export async function withinCreditBudget(store: CheckStore, flags: VerifyFlags, namespace: string, now: number) {
  const day = new Date(now).toISOString().slice(0, 10);
  if (await store.count(namespace + ":day:" + day, 172800) > flags.internetDailyMaxCredits) return false;
  return flags.internetMonthlyMaxCredits === null ||
    await store.count(namespace + ":month:" + day.slice(0, 7), 32 * 86400) <= flags.internetMonthlyMaxCredits;
}

export interface HttpDependencies {
  flags: VerifyFlags;
  timing: TimingProfile;
  providers: VerifyProviders;
  store: CheckStore;
  identity: string;
  secret: string;
  namespace: string;
  histories: readonly FactHistory[];
  limit: (scope: "analyze" | "internet" | "credit" | "result") => Promise<Limit>;
  retain: (promise: Promise<void>) => void;
  now?: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const error = (status: number) => Response.json({ error: status === 404 ? "not-found" : "check-unavailable" }, { status, headers });
interface RecordV5 {
  status: "running" | "done" | "failed";
  tokenHash: string;
  expiresAt: number;
  deadlineAt: number;
  verification?: VerificationResultV5;
}

export async function handleCheck(request: Request, deps: HttpDependencies, id?: string): Promise<Response> {
  const { store, flags, timing, namespace, limit } = deps;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  if (!flags.v5Enabled) return error(404);
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if ((site && site !== "same-origin") || (origin && origin !== new URL(request.url).origin)) return error(403);
  if (!deps.identity || deps.secret.length < 32) return error(503);
  const statusKey = (checkId: string) => namespace + ":check:" + checkId;
  const sign = (value: string) => createHmac("sha256", deps.secret).update(value).digest("hex");
  const remaining = (record: RecordV5) => Math.floor((record.expiresAt - now()) / 1000);
  try {
    const gate = await limit(id ? "result" : "analyze");
    if (!gate.configured || !gate.allowed) return error(gate.configured ? 429 : 503);
    if (id !== undefined) {
      const token = request.headers.get("x-rufact-result-token");
      if (!UUID.test(id) || !token || !/^[0-9a-f]{64}$/u.test(token)) return error(404);
      const key = statusKey(id);
      const record = await store.get<RecordV5>(key);
      if (!record || remaining(record) <= 0 || !timingSafeEqual(Buffer.from(digest(token)), Buffer.from(record.tokenHash))) {
        return error(404);
      }
      if (request.method === "DELETE" && record.status === "running") {
        await store.put(key + ":cancel", { cancelled: true }, Math.min(125, remaining(record)));
        return Response.json({ status: "cancelling" }, { status: 202, headers });
      }
      return Response.json({ status: record.status, verification: record.verification }, { headers });
    }
    if (request.method !== "POST") return error(405);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return error(415);
    let input: unknown;
    try {
      input = JSON.parse(await readBoundedText(request, { maxBytes: 24_000, signal: request.signal }));
    } catch (err) { return error(err instanceof BodyTooLargeError ? 413 : 400); }
    if (!input || typeof input !== "object" || Array.isArray(input) || !("text" in input) ||
        typeof input.text !== "string" || !input.text.trim() || input.text.length > 5000 ||
        !("clientRequestId" in input) || typeof input.clientRequestId !== "string" || !UUID.test(input.clientRequestId) ||
        Object.keys(input).length !== 2) return error(400);
    const text = input.text.trim();
    const idem = sign(JSON.stringify(["verify-idem-v1", deps.identity, input.clientRequestId, digest(text)]));
    const idemKey = namespace + ":idem:" + idem;
    const next = randomUUID();
    const ttl = flags.resultTtlSeconds;
    const fresh = await store.put(idemKey, { id: next }, Math.min(600, ttl), true);
    const checkId = fresh ? next : (await store.get<{ id: string }>(idemKey))?.id;
    if (!checkId) return error(409);
    const key = statusKey(checkId);
    const token = sign("verify-result-v1|" + checkId + "|" + idem);
    const record: RecordV5 | null = fresh ? {
      status: "running", tokenHash: digest(token), expiresAt: startedAt + ttl * 1000,
      deadlineAt: deadlinesFor(timing, startedAt).deadlineAt,
    } : await store.get<RecordV5>(key);
    if (!record || remaining(record) <= 0) return error(409);
    if (fresh) {
      const quota = await limit("internet");
      if (!quota.configured || !quota.allowed) {
        await store.put(key, { ...record, status: "failed" }, remaining(record));
        return error(quota.configured ? 429 : 503);
      }
      if (request.signal.aborted || !await store.put(key, record, remaining(record), true)) return error(503);
    }
    const encoder = new TextEncoder();
    let connected = true;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        function emit(value: object) {
          if (connected) controller.enqueue(encoder.encode(JSON.stringify({ v: 5, ...value }) + "\n"));
        }
        emit({ type: "accepted", checkId, resultToken: token, ttlSeconds: remaining(record),
          serverNow: new Date(now()).toISOString(), deadlineAt: new Date(record.deadlineAt).toISOString() });
        const job = async () => {
          const stop = new AbortController();
          const spend = async () => {
            if (stop.signal.aborted) return false;
            const global = await limit("credit");
            if (!global.configured) throw new Error("Budget unavailable");
            return global.allowed && withinCreditBudget(store, flags, namespace, now());
          };
          // A lost HTTP connection is recoverable. Only an authenticated cancellation stops a running job.
          let checking = false;
          const checkStop = async () => {
            if (checking || stop.signal.aborted) return;
            checking = true;
            try { if (await store.get(key + ":cancel")) stop.abort(); }
            catch { stop.abort(); }
            finally { checking = false; }
          };
          const timer = fresh ? setInterval(() => void checkStop(), 1000) : undefined;
          const ping = fresh ? setInterval(() => emit({ type: "ping" }), 10_000) : undefined;
          try {
            if (fresh) {
              const verification = await verify({
                id: checkId, text, startedAt, flags, timing, providers: deps.providers, signal: stop.signal, spend,
                now, histories: deps.histories, onStage: event => emit({ type: "stage", ...event }),
              });
              record.status = "done";
              record.verification = verification;
              if (remaining(record) > 0) await store.put(key, record, remaining(record)).catch(() => false);
            }
            if (record.verification) {
              const language = record.verification.input.language;
              const locale = language === "en" || language === "ru" ? language :
                record.verification.input.script === "cyrillic" ? "uz-cyrl" : "uz";
              emit({ type: "result", verification: record.verification, summary: coverageLine(record.verification.coverage, locale) });
            } else if (record.status === "failed") emit({ type: "error", code: "check-unavailable" });
          } catch {
            if (remaining(record) > 0) await store.put(key, { ...record, status: "failed" }, remaining(record)).catch(() => false);
            emit({ type: "error", code: "check-unavailable" });
          } finally {
            clearInterval(timer);
            clearInterval(ping);
            if (connected) controller.close();
          }
        };
        deps.retain(job());
      },
      cancel() { connected = false; },
    });
    return new Response(stream, { headers: { ...headers, "Content-Type": "application/x-ndjson; charset=utf-8" } });
  } catch { return error(503); }
}
