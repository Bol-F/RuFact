import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { VerificationResultV5 } from "../../verify/contract.ts";
import { coverageLine } from "../../verify/coverage.ts";
import type { FactHistory } from "../../verify/facts.ts";
import type { VerifyFlags } from "../../verify/flags.ts";
import { deadlinesFor, type TimingProfile } from "../../verify/timing.ts";
import { BodyTooLargeError, readBoundedText } from "../bounded-text.ts";
import { withinCreditBudget, type CreditStore } from "./budget.ts";
import { verify } from "./pipeline.ts";
import type { VerifyProviders } from "./providers.ts";

interface Limit { allowed: boolean; configured: boolean }
export interface CheckStore extends CreditStore {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: object, ttl: number, onlyNew?: boolean): Promise<boolean>;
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
  salt: string;
  expiresAt: number;
  deadlineAt: number;
  verification?: VerificationResultV5;
}

export async function handleCheck(request: Request, deps: HttpDependencies, id?: string): Promise<Response> {
  const { store, flags, timing, namespace, limit } = deps;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  if (!flags.v5Enabled || flags.production) return error(404);
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if ((site && site !== "same-origin") || (origin && origin !== new URL(request.url).origin)) return error(403);
  if (!deps.identity || deps.secret.length < 32) return error(503);
  const statusKey = (checkId: string) => namespace + ":check:" + checkId;
  const sign = (value: string) => createHmac("sha256", deps.secret).update(value).digest("hex");
  const resultToken = (id: string, salt: string) => sign("verify-result-v2|" + id + "|" + salt);
  const expiredJob = (record: RecordV5) => record.status === "running" && now() >= record.deadlineAt;
  const remaining = (record: RecordV5) => Math.floor((record.expiresAt - now()) / 1000);
  try {
    const gate = await limit(id ? "result" : "analyze");
    if (!gate.configured || !gate.allowed) return error(gate.configured ? 429 : 503);
    if (id !== undefined) {
      const token = request.headers.get("x-rufact-result-token");
      if (!UUID.test(id) || !token || !/^[0-9a-f]{64}$/u.test(token)) return error(404);
      const key = statusKey(id);
      const record = await store.get<RecordV5>(key);
      if (!record?.salt || remaining(record) <= 0 || !timingSafeEqual(Buffer.from(token), Buffer.from(resultToken(id, record.salt)))) {
        return error(404);
      }
      if (expiredJob(record)) return Response.json({ status: "failed" }, { headers });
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
    // A mobile network change must not fork paid work. Bind the opaque ID to the random request
    // nonce and exact input bytes (including original quote offsets), never to the current IP.
    const hash = sign(JSON.stringify(["verify-idem-v2", input.clientRequestId.toLowerCase(), digest(JSON.stringify(text))]));
    const variant = (8 + (parseInt(hash[16], 16) & 3)).toString(16);
    const checkId = [hash.slice(0, 8), hash.slice(8, 12), "4" + hash.slice(13, 16),
      variant + hash.slice(17, 20), hash.slice(20, 32)].join("-");
    const ttl = flags.resultTtlSeconds;
    const key = statusKey(checkId);
    const initial: RecordV5 = {
      status: "running", salt: randomUUID(), expiresAt: startedAt + ttl * 1000,
      deadlineAt: deadlinesFor(timing, startedAt).deadlineAt,
    };
    if (request.signal.aborted || remaining(initial) <= 0) return error(503);
    // NX publishes the running record in one operation. No dangling idempotency pointer.
    const fresh = await store.put(key, initial, remaining(initial), true);
    const record = fresh ? initial : await store.get<RecordV5>(key);
    if (!record?.salt || remaining(record) <= 0) return error(409);
    if (expiredJob(record)) return error(503);
    const token = resultToken(checkId, record.salt);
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
            if (stop.signal.aborted || !await withinCreditBudget(store, flags, namespace, now())) return false;
            const global = await limit("credit");
            if (!global.configured) throw new Error("Budget unavailable");
            return global.allowed;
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
                authorizeInternet: () => limit("internet"),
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
