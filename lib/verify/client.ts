import { AnalysisRequestError, parseRetryAfter, type AnalysisResponse } from "../api.ts";
import { STAGE_NAMES, type VerificationResultV5 } from "./contract.ts";
import { projectVerification } from "./project.ts";
import { timingFor } from "./timing.ts";

const route = "/api/v2/check";
const request: RequestInit = { cache: "no-store", mode: "same-origin", redirect: "error" };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const maxResult = 512 * 1024;
const unavailable = () => new AnalysisRequestError("unavailable", "Verification unavailable.");

function httpError(response: Response) {
  const { status } = response;
  const kind = status === 429 ? "rate-limited" : [408, 504].includes(status) ? "timeout"
    : [400, 403, 413, 415].includes(status) ? "rejected" : "unavailable";
  return new AnalysisRequestError(kind, "Verification unavailable.", status,
    status === 429 ? parseRetryAfter(response.headers.get("Retry-After")) : null);
}

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

// An interrupted record is never a partial result. The next step is determined by
// whether we have already received a valid acceptance and its recovery token.
async function* records(response: Response, signal: AbortSignal, streaming: boolean) {
  if (!response.body) return;
  const reader = response.body.getReader();
  const stop = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", stop, { once: true });
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let raw = "", total = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      // The server pings every 10 s. A half-open connection should leave time for recovery.
      const idle = setTimeout(stop, 15_000);
      const part = await reader.read().catch(() => null).finally(() => clearTimeout(idle));
      signal.throwIfAborted();
      if (!part) return;
      total += part.value?.byteLength ?? 0;
      if (total > (streaming ? 2 : 1) * maxResult) throw unavailable();
      try { raw += decoder.decode(part.value, { stream: !part.done }); }
      catch { return; }
      const lines = streaming ? raw.split("\n") : [raw];
      raw = part.done ? "" : lines.pop()!;
      if (raw.length > maxResult) throw unavailable();
      for (const line of lines) {
        if (!line.trim()) continue;
        const size = new TextEncoder().encode(line).byteLength;
        if (size > maxResult) throw unavailable();
        let event;
        try { event = JSON.parse(line); }
        catch { return; }
        if (!event || typeof event !== "object" || Array.isArray(event)) throw unavailable();
        if (streaming && (event.v !== 5 || (event.type !== "result" && size > 65_536))) throw unavailable();
        yield event;
      }
      if (part.done) return;
    }
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}

export async function checkV5(text: string, locale: "uz" | "ru" | "en", external: AbortSignal,
  send: typeof fetch = fetch): Promise<AnalysisResponse | null> {
  const body = JSON.stringify({ text, clientRequestId: crypto.randomUUID() });
  const deadline = new AbortController();
  const signal = AbortSignal.any([external, deadline.signal]);
  let timer = setTimeout(() => deadline.abort(), timingFor(60).clientAbortMs);
  let id = "", token = "";
  const recovery = () => ({
    ...request, headers: { "x-rufact-result-token": token },
  });
  const cancel = () => {
    if (id) void send(route + "/" + id, { ...recovery(), method: "DELETE", keepalive: true }).catch(() => {});
  };
  const project = (value: VerificationResultV5): AnalysisResponse => {
    signal.throwIfAborted();
    if (!id || value?.checkId !== id || value.referenceSource !== "site") throw unavailable();
    const review = projectVerification(value, text, locale);
    // A nonfactual input needs neither a source badge nor a provider error.
    if (!value.coverage.claimsExtracted) {
      return { label: "UNSURE", confidence: 0, meta: { engine: "unavailable",
        engineVersion: value.headline.value === "OPINION_ONLY" ? "v5-opinion" : "v5-no-facts",
        externalSourcesChecked: false, inputLanguage: value.input.language } };
    }
    return { label: "UNSURE", confidence: 0, geminiReview: review,
      meta: { engine: "unavailable", engineVersion: "v5",
        externalSourcesChecked: review.status === "complete", inputLanguage: value.input.language } };
  };
  external.addEventListener("abort", cancel, { once: true });
  try {
    // The server keys idempotency by clientRequestId and text. Never resubmit after acceptance.
    for (let attempt = 0; attempt < 2 && !id; attempt++) {
      signal.throwIfAborted();
      const response = await send(route, { ...request, method: "POST", signal, body,
        headers: { "Content-Type": "application/json" } }).catch(() => null);
      signal.throwIfAborted();
      if (!response) continue;
      if (response.status === 404 && attempt === 0) return null;
      if (!response.ok) throw httpError(response);
      for await (const event of records(response, signal, true)) {
        signal.throwIfAborted();
        if (event.type === "accepted") {
          if (typeof event.deadlineAt !== "string" || typeof event.serverNow !== "string") throw unavailable();
          const windowMs = Date.parse(event.deadlineAt) - Date.parse(event.serverNow);
          if (id || typeof event.checkId !== "string" || !uuid.test(event.checkId) ||
              typeof event.resultToken !== "string" || !/^[a-f0-9]{64}$/u.test(event.resultToken) ||
              !Number.isFinite(windowMs) || windowMs > 120_000) throw unavailable();
          id = event.checkId;
          token = event.resultToken;
          // Use server-relative time, independent of the browser clock. Allow a final private read.
          clearTimeout(timer);
          timer = setTimeout(() => deadline.abort(), Math.max(0, windowMs) + 10_000);
        } else if (!id) throw unavailable();
        else if (event.type === "result") return project(event.verification);
        else if (event.type === "ping") continue;
        else if (event.type === "stage" && STAGE_NAMES.includes(event.stage) &&
            ["started", "done", "failed", "skipped"].includes(event.state)) continue;
        else throw unavailable();
      }
    }
    if (!id) throw new AnalysisRequestError("network", "Verification connection interrupted.");
    const backoff = [2, 3, 5, 8, 13];
    let retryAfter = 0;
    for (let poll = 0; ; poll++) {
      await pause(Math.max(retryAfter, backoff[poll] ?? 15) * 1000, signal);
      retryAfter = 0;
      const response = await send(route + "/" + id, { ...recovery(), signal }).catch(() => null);
      signal.throwIfAborted();
      if (!response || response.status >= 500) continue;
      if (response.status === 429) {
        retryAfter = parseRetryAfter(response.headers.get("Retry-After")) ?? 0;
        continue;
      }
      if (!response.ok) throw httpError(response);
      for await (const record of records(response, signal, false)) {
        if (record.status === "done") return project(record.verification);
        if (record.status !== "running") throw unavailable();
      }
    }
  } catch (error) {
    if (external.aborted) throw new AnalysisRequestError("cancelled", "Verification cancelled.");
    if (deadline.signal.aborted) throw new AnalysisRequestError("timeout", "Verification timed out.");
    throw error instanceof AnalysisRequestError ? error : unavailable();
  } finally {
    clearTimeout(timer);
    external.removeEventListener("abort", cancel);
  }
}
