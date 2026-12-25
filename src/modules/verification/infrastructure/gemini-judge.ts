// Asks Gemini to judge the claims of a text against the sources that were found.
import { createAbortScope } from "#src/platform/http/abort-scope.ts";
import { readBoundedText } from "#src/platform/http/bounded-text.ts";
import { LANGUAGE_PACKS } from "#src/modules/language/domain/rules/index.ts";
import { countsFromToday } from "#src/modules/language/domain/rules/dates.ts";
import { UZBEK_SOURCE_GUIDANCE, WIDER_SOURCE_GUIDANCE } from "#src/modules/sources/domain/preferred-sources.ts";
import { isRecord, parseAssessment } from "../application/judge-answer.ts";
import { judgeInput, responseSchema, systemInstruction, type Extras } from "../application/judge-prompt.ts";
import type { JudgeRefusal, JudgeRequest, JudgeSeen } from "../application/ports.ts";
import type { GeminiAssessment } from "../domain/assessment.ts";
import { reportsStatement } from "../domain/attribution.ts";
import type { ClaimDetail } from "../domain/finding.ts";
import { DEFAULT_GEMINI_MODEL } from "../domain/models.ts";
import type { GeminiReviewUnavailable } from "../domain/source-review.ts";

const GEMINI_API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_PROVIDER_RESPONSE_BYTES = 128_000;

const amount = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : 0);

function unavailable(
  reason: GeminiReviewUnavailable["reason"],
): GeminiReviewUnavailable {
  return { status: "unavailable", provider: "gemini", reason };
}

function responseText(value: unknown) {
  if (!isRecord(value) || !Array.isArray(value.candidates)) {
    return null;
  }

  const candidate = value.candidates[0];
  if (!isRecord(candidate)) {
    return null;
  }

  if (
    typeof candidate.finishReason === "string" &&
    candidate.finishReason !== "STOP"
  ) {
    return null;
  }

  if (!isRecord(candidate.content) || !Array.isArray(candidate.content.parts)) {
    return null;
  }

  const text = candidate.content.parts
    .filter(isRecord)
    .map((part) => part.text)
    .filter((part): part is string => typeof part === "string")
    .join("")
    .trim();

  return text || null;
}

function wasBlocked(value: unknown) {
  if (!isRecord(value)) {
    return false;
  }

  if (
    isRecord(value.promptFeedback) &&
    typeof value.promptFeedback.blockReason === "string"
  ) {
    return true;
  }

  if (!Array.isArray(value.candidates) || !isRecord(value.candidates[0])) {
    return false;
  }

  const reason = value.candidates[0].finishReason;
  return (
    reason === "SAFETY" ||
    reason === "BLOCKLIST" ||
    reason === "PROHIBITED_CONTENT" ||
    reason === "SPII"
  );
}

export async function requestGeminiAssessment({
  text,
  locale = "uz",
  apiKey,
  model,
  evidence,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
  signal,
  topic = "general",
  uzbekSources = false,
  internationalSources = false,
  referenceIds = [],
  officialIds = [],
  actIds = [],
  wordingWarnings = [],
  language,
  acceptUnquoted = false,
  compareEvents = false,
  today,
  posted = false,
  detail,
  observe,
  onStatus,
}: JudgeRequest): Promise<GeminiAssessment> {
  const abortScope = createAbortScope(signal, timeoutMs);
  // Only a text that reports somebody's words is asked about them, so no other text's prompt changes.
  const day = today && (posted || countsFromToday(text))
    ? `${posted ? `The user text was posted on ${today}` : `Today's date is ${today}`}: words such as "today", "yesterday" and "now" in it count from that day. A source about another day does not settle such a claim.` : undefined;
  const extras: Extras = { statement: reportsStatement(text), events: compareEvents, day };

  try {
    const response = await fetchImpl(
      `${GEMINI_API_ROOT}/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemInstruction(locale, topic, uzbekSources ? UZBEK_SOURCE_GUIDANCE : internationalSources ? WIDER_SOURCE_GUIDANCE : undefined, wordingWarnings, referenceIds, officialIds, actIds, extras) }],
          },
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: judgeInput(text, evidence, locale),
                },
              ],
            },
          ],
          generationConfig: {
            // Gemini 3.x recommends default sampling; lowered temperature can cause loops.
            // This is not a substitute for the provider deadline or evidence validation.
            maxOutputTokens: 4_096,
            // Thought tokens count inside maxOutputTokens. flash-lite already defaults to minimal;
            // pinned so a provider default change cannot silently slow checks. Other models keep their default.
            ...(model === DEFAULT_GEMINI_MODEL ? { thinkingConfig: { thinkingLevel: "minimal" } } : {}),
            // Version-matched REST documentation uses responseFormat; responseSchema is deprecated.
            responseFormat: { text: { mimeType: "APPLICATION_JSON", schema: responseSchema(extras) } },
          },
        }),
        cache: "no-store",
        signal: abortScope.signal,
      },
    );

    onStatus?.(response.status);
    if (response.status === 429) {
      return unavailable("rate-limited");
    }
    if (!response.ok) {
      return unavailable("upstream-error");
    }

    let payload: unknown;
    try {
      const rawPayload = await readBoundedText(response, {
        maxBytes: MAX_PROVIDER_RESPONSE_BYTES,
        signal: abortScope.signal,
      });
      payload = JSON.parse(rawPayload);
    } catch {
      return unavailable(abortScope.signal.aborted ? "timeout" : "invalid-response");
    }

    const usage = isRecord(payload) && isRecord(payload.usageMetadata) ? payload.usageMetadata : {};
    const seen: JudgeSeen = { tokensIn: amount(usage.promptTokenCount), tokensOut: amount(usage.candidatesTokenCount) + amount(usage.thoughtsTokenCount) };
    const refuse = (why: JudgeRefusal) => { seen.refusal = why; return null; };
    try {
      if (wasBlocked(payload)) {
        return unavailable("blocked");
      }

      const textPayload = responseText(payload);
      let parsed: unknown;
      try {
        parsed = textPayload ? JSON.parse(textPayload) : refuse("no-json");
      } catch {
        parsed = refuse("no-json");
      }
      if (seen.refusal) return unavailable("invalid-response");

      const details: ClaimDetail[] = [];
      const assessment = parseAssessment(parsed, model, text, evidence, locale, language ? LANGUAGE_PACKS[language] : null, acceptUnquoted, referenceIds, refuse, extras, details);
      if (!assessment) return unavailable("invalid-response");
      detail?.(details);
      return assessment;
    } finally {
      observe?.(seen);
    }
  } catch {
    return unavailable(abortScope.signal.aborted ? "timeout" : "upstream-error");
  } finally {
    abortScope.cleanup();
  }
}
