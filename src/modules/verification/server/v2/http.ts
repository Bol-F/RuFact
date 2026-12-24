import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { CHECK_CONTRACT_VERSION, type CheckResult } from "../../domain/contract.ts";
import type { VerifyFlags } from "../../domain/flags.ts";
import { BodyTooLargeError, readBoundedText } from "#src/platform/http/bounded-text.ts";

// The v2 API is a way to carry a check, not another check: an ID that makes a repeated request free, a private token to
// fetch the result after a lost connection, and a way to cancel. What is checked and how comes from `check`.
interface Limit { allowed: boolean; configured: boolean }
export interface CheckStore {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: object, ttl: number, onlyNew?: boolean): Promise<boolean>;
}

export interface HttpDependencies {
  flags: VerifyFlags;
  /** The shared engine. It counts the check against the visitor's limits itself. */
  check: (text: string, options: { signal: AbortSignal; withinMs: number }) => Promise<Pick<CheckResult, "analysis" | "findings">>;
  /** How long a check may take, counted from the arrival of the request. */
  windowMs: number;
  store: CheckStore;
  identity: string;
  secret: string;
  namespace: string;
  limit: (scope: "analyze" | "result") => Promise<Limit>;
  retain: (promise: Promise<void>) => void;
  now?: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const error = (status: number) => Response.json({ error: status === 404 ? "not-found" : "check-unavailable" }, { status, headers });
interface CheckRecord {
  status: "running" | "done" | "failed";
  salt: string;
  expiresAt: number;
  deadlineAt: number;
  result?: CheckResult;
}

/** What is left of a check that was cancelled, deleted or broken. The ID stays taken, so a repeat starts no paid work. */
const withoutResult = ({ salt, expiresAt, deadlineAt }: CheckRecord): CheckRecord => ({ status: "failed", salt, expiresAt, deadlineAt });

export async function handleCheck(request: Request, deps: HttpDependencies, id?: string): Promise<Response> {
  const { store, flags, namespace, limit } = deps;
  const now = deps.now ?? Date.now;
  const startedAt = now();
  if (!flags.apiEnabled || flags.production) return error(404);
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if ((site && site !== "same-origin") || (origin && origin !== new URL(request.url).origin)) return error(403);
  if (!deps.identity || deps.secret.length < 32) return error(503);
  const statusKey = (checkId: string) => namespace + ":check:" + checkId;
  const sign = (value: string) => createHmac("sha256", deps.secret).update(value).digest("hex");
  const resultToken = (id: string, salt: string) => sign("verify-result-v2|" + id + "|" + salt);
  const expiredJob = (record: CheckRecord) => record.status === "running" && now() >= record.deadlineAt;
  const remaining = (record: CheckRecord) => Math.floor((record.expiresAt - now()) / 1000);
  try {
    const gate = await limit(id ? "result" : "analyze");
    if (!gate.configured || !gate.allowed) return error(gate.configured ? 429 : 503);
    if (id !== undefined) {
      const token = request.headers.get("x-rufact-result-token");
      if (!UUID.test(id) || !token || !/^[0-9a-f]{64}$/u.test(token)) return error(404);
      const key = statusKey(id);
      const record = await store.get<CheckRecord>(key);
      if (!record?.salt || remaining(record) <= 0 || !timingSafeEqual(Buffer.from(token), Buffer.from(resultToken(id, record.salt)))) {
        return error(404);
      }
      if (expiredJob(record)) return Response.json({ status: "failed" }, { headers });
      if (request.method === "DELETE") {
        // First the wish, then a look at the record. The job stores first and then looks for the wish, so one of the two
        // always sees the other, and no result of a cancelled check stays.
        await store.put(key + ":cancel", { cancelled: true }, Math.min(125, remaining(record)));
        const latest = await store.get<CheckRecord>(key) ?? record;
        if (latest.status === "running") return Response.json({ status: "cancelling" }, { status: 202, headers });
        await store.put(key, withoutResult(latest), remaining(latest));
        return Response.json({ status: "deleted" }, { headers });
      }
      return Response.json({ status: record.status, result: record.result }, { headers });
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
    const initial: CheckRecord = {
      status: "running", salt: randomUUID(), expiresAt: startedAt + ttl * 1000,
      deadlineAt: startedAt + deps.windowMs,
    };
    if (request.signal.aborted || remaining(initial) <= 0) return error(503);
    // NX publishes the running record in one operation. No dangling idempotency pointer.
    const fresh = await store.put(key, initial, remaining(initial), true);
    const record = fresh ? initial : await store.get<CheckRecord>(key);
    if (!record?.salt || remaining(record) <= 0) return error(409);
    if (expiredJob(record)) return error(503);
    const token = resultToken(checkId, record.salt);
    const encoder = new TextEncoder();
    let connected = true;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        function emit(value: object) {
          if (connected) controller.enqueue(encoder.encode(JSON.stringify({ v: 2, ...value }) + "\n"));
        }
        emit({ type: "accepted", checkId, resultToken: token, ttlSeconds: remaining(record),
          serverNow: new Date(now()).toISOString(), deadlineAt: new Date(record.deadlineAt).toISOString() });
        const job = async () => {
          const stop = new AbortController();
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
              const checked = await deps.check(text, { signal: stop.signal, withinMs: record.deadlineAt - now() });
              // A cancelled check says nothing about the text, so it leaves no result behind.
              if (stop.signal.aborted) throw new Error("Cancelled");
              record.status = "done";
              record.result = { contract: CHECK_CONTRACT_VERSION, checkId, createdAt: new Date(startedAt).toISOString(), ...checked };
              if (remaining(record) > 0) await store.put(key, record, remaining(record)).catch(() => false);
              if (await store.get(key + ":cancel")) throw new Error("Cancelled");
            }
            if (record.result) emit({ type: "result", result: record.result });
            else if (record.status === "failed") emit({ type: "error", code: "check-unavailable" });
          } catch {
            if (remaining(record) > 0) await store.put(key, withoutResult(record), remaining(record)).catch(() => false);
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
