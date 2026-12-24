import "server-only";

import type { GeminiReviewUnavailable } from "../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { SearchTopic } from "#src/shared/search-topics.ts";
import type { TextLanguage } from "#src/modules/language/domain/detection/text-language.ts";
import { getGeminiAssessment, getTableAssessment, isGeminiReviewConfigured, type AssessmentOptions } from "./assessment.ts";
import type { GeminiAssessment } from "../infrastructure/gemini-judge.ts";
import { gateSourceCheck } from "#src/modules/billing/server/plan-gate.ts";
import { rateLimitIdentifier, rateLimitInternetRequest } from "#src/platform/rate-limit.ts";
import { readCookie, readSession, SESSION_COOKIE, sessionSecret } from "#src/modules/account/server/session.ts";

const unavailable = (reason: GeminiReviewUnavailable["reason"]): GeminiReviewUnavailable => ({ status: "unavailable", provider: "gemini", reason });

export interface SourceCheck {
  text: string;
  locale: AppLocale;
  inputLanguage: TextLanguage;
  topic: SearchTopic;
  signal: AbortSignal;
}

/**
 * One source check for an HTTP request, counted against the visitor's limits. The website and the v2 API both come
 * through here, so neither can check a text in another way or past the limits. The caller has already applied the
 * general request limit.
 */
export async function checkSources(
  request: Request, { text, locale, inputLanguage, topic, signal }: SourceCheck,
  { deadlineAt, route, findings }: Pick<AssessmentOptions, "deadlineAt" | "route" | "findings">,
): Promise<GeminiAssessment> {
  if (!isGeminiReviewConfigured()) return getGeminiAssessment(text, locale, signal, inputLanguage, topic);

  // Before the search limits: a table answer searches nothing.
  const fromTable = await getTableAssessment(text, locale, { signal, route, findings });
  if (fromTable) return fromTable;

  const sourceLimit = await gateSourceCheck({
    userId: readSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE), Date.now(), sessionSecret()),
    freeIdentifier: await rateLimitIdentifier(request),
    fallback: () => rateLimitInternetRequest(request),
  });
  if (!sourceLimit.configured) return unavailable("search-error");
  if (!sourceLimit.allowed) return unavailable("search-rate-limited");
  return getGeminiAssessment(text, locale, signal, inputLanguage, topic, { deadlineAt, route, findings, paid: sourceLimit.paid });
}
