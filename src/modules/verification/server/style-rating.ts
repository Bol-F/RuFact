import "server-only";

import { createAbortScope } from "#src/platform/http/abort-scope.ts";
import { readBoundedText } from "#src/platform/http/bounded-text.ts";
import type { AnalysisResponse } from "../domain/analysis.ts";
import { createMlServiceAuthorization } from "../infrastructure/ml-service-auth.ts";

const ML_TIMEOUT_MS = 8_000;
const MAX_ML_RESPONSE_BYTES = 128_000;

function isAnalysisPayload(value: unknown): value is AnalysisResponse {
  if (!value || typeof value !== "object") {
    return false;
  }

  const payload = value as Record<string, unknown>;
  return (
    (payload.label === "REAL" || payload.label === "FAKE") &&
    typeof payload.confidence === "number" &&
    Number.isFinite(payload.confidence) &&
    payload.confidence >= 0 &&
    payload.confidence <= 1 &&
    Boolean(payload.meta && typeof payload.meta === "object" &&
      ["ru", "en"].includes((payload.meta as Record<string, unknown>).language as string))
  );
}

/** The wording model's rating, or only that there is none. It says how a text is written, never whether it is true. */
export async function requestStyleRating(
  endpoint: string,
  text: string,
  requestSignal: AbortSignal,
): Promise<{ ok: true; payload: AnalysisResponse } | { ok: false }> {
  const abortScope = createAbortScope(requestSignal, ML_TIMEOUT_MS);
  const requestBody = JSON.stringify({ text, language: "auto" });

  let authorization: ReturnType<typeof createMlServiceAuthorization>;
  try {
    authorization = createMlServiceAuthorization(requestBody);
  } catch {
    abortScope.cleanup();
    return { ok: false };
  }

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authorization.token}`,
        "Content-Type": "application/json",
        "X-Request-ID": authorization.requestId,
      },
      body: requestBody,
      cache: "no-store",
      redirect: "error",
      signal: abortScope.signal,
    });

    if (!response.ok) {
      return { ok: false };
    }

    const payload: unknown = JSON.parse(await readBoundedText(response, {
      maxBytes: MAX_ML_RESPONSE_BYTES,
      signal: abortScope.signal,
    }));
    if (!isAnalysisPayload(payload)) {
      return { ok: false };
    }

    return { ok: true, payload };
  } catch {
    return { ok: false };
  } finally {
    abortScope.cleanup();
  }
}
