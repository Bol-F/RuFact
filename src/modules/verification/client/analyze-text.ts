import { isSearchTopic } from "#src/shared/search-topics.ts";
import { parseRetryAfter } from "#src/shared/retry-after.ts";
import type { AnalysisErrorKind, AnalysisResponse } from "../domain/analysis.ts";
import type { GeminiReviewRequestOptions } from "../domain/source-review.ts";
import { DEMO_META } from "./demo-analysis.ts";
import { sanitizeAnalysisResponse } from "./read-analysis.ts";

const MAX_TEXT_LENGTH = 5_000;
const REQUEST_TIMEOUT_MS = 32_000;
/** A failed check, classified so the interface can say what happened and what to do. */
export class AnalysisRequestError extends Error {
  readonly kind: AnalysisErrorKind;
  readonly status: number | null;
  /** Seconds until a retry is allowed, from a 429 Retry-After header. */
  readonly retryAfterSeconds: number | null;

  constructor(kind: AnalysisErrorKind, message: string, status: number | null = null, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = "AnalysisRequestError";
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function errorFromStatus(response: Response) {
  const message = `Analysis request failed with status ${response.status}.`;
  if (response.status === 429) {
    return new AnalysisRequestError("rate-limited", message, 429, parseRetryAfter(response.headers.get("Retry-After")));
  }
  if ([400, 403, 413, 415].includes(response.status)) {
    return new AnalysisRequestError("rejected", message, response.status);
  }
  // The hosting platform ends a function that runs past its limit with 504
  // before the client timer fires, so a gateway timeout is a slow check too.
  if (response.status === 504 || response.status === 408) {
    return new AnalysisRequestError("timeout", message, response.status);
  }
  return new AnalysisRequestError("unavailable", message, response.status);
}

export interface AnalyzeTextOptions extends GeminiReviewRequestOptions {
  /** Lets the person stop waiting; the request is aborted, not left running in the tab. */
  signal?: AbortSignal;
}

/**
 * Sends text through the same-origin Next.js route. That route reads the server-only
 * ML_API_URL setting and proxies FastAPI without exposing backend topology to browsers.
 * Source review is independent of ML. Without either result, the route returns
 * an explicit UNSURE/no-model response rather than a synthetic classifier verdict.
 */
export async function analyzeText(
  text: string,
  options: AnalyzeTextOptions = {},
): Promise<AnalysisResponse> {
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new Error("Введите текст для проверки.");
  }

  const normalizedText = text.trim();

  if (normalizedText.length > MAX_TEXT_LENGTH) {
    throw new Error("Текст не должен превышать 5000 символов.");
  }

  if (options.topic !== undefined && !isSearchTopic(options.topic)) {
    throw new Error("Invalid search topic.");
  }

  const external = options.signal;
  if (external?.aborted) {
    throw new AnalysisRequestError("cancelled", "Analysis request was cancelled.");
  }
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  const cancel = () => controller.abort();
  external?.addEventListener("abort", cancel, { once: true });
  const abortedError = () => timedOut
    ? new AnalysisRequestError("timeout", "Analysis request timed out.")
    : new AnalysisRequestError("cancelled", "Analysis request was cancelled.");

  try {
    let response: Response;
    try {
      response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: normalizedText,
          useGemini: options.useGemini === true,
          locale: options.locale ?? "uz",
          ...(options.topic && options.topic !== "general" ? { topic: options.topic } : {}),
        }),
        cache: "no-store",
        signal: controller.signal,
      });
    } catch {
      throw controller.signal.aborted
        ? abortedError()
        : new AnalysisRequestError("network", "Analysis request could not reach the server.");
    }

    if (!response.ok) {
      throw errorFromStatus(response);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (controller.signal.aborted) throw abortedError();
      throw new AnalysisRequestError("unavailable", "Analysis response has an invalid shape.", response.status);
    }
    const parsed = sanitizeAnalysisResponse(
      payload,
      normalizedText,
      DEMO_META,
      options.locale ?? "uz",
    );

    if (!parsed) {
      throw new AnalysisRequestError("unavailable", "Analysis response has an invalid shape.", response.status);
    }

    return parsed;
  } finally {
    clearTimeout(timeoutId);
    external?.removeEventListener("abort", cancel);
  }
}
