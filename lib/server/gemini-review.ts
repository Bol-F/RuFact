import "server-only";

import type { GeminiReviewUnavailable } from "../gemini-review";
import {
  BACKUP_GEMINI_MODEL,
  DEFAULT_GEMINI_MODEL,
  type GeminiAssessment,
} from "./gemini-review-core";
import { requestAnalysisAssessment } from "./analysis-search";
import { requestUzbekWarnings } from "./uzbek-style-core";
import type { AppLocale } from "../i18n";
import { detectTextLanguage, type TextLanguage } from "../text-language";
import type { SearchTopic } from "../search-topics";

const ALLOWED_GEMINI_MODELS = new Set([
  DEFAULT_GEMINI_MODEL,
  "gemini-3.8-flash",
]);

function unavailable(
  reason: GeminiReviewUnavailable["reason"],
): GeminiReviewUnavailable {
  return {
    status: "unavailable",
    provider: "gemini",
    reason,
  };
}

function isEnabled() {
  return process.env.GEMINI_REVIEW_ENABLED?.trim().toLowerCase() === "true";
}

/** Off unless UZBEK_STYLE_CHECK=true: then Uzbek texts also go to our own model server. */
function uzbekWordingCheck() {
  const mlApiUrl = process.env.ML_API_URL?.trim();
  if (process.env.UZBEK_STYLE_CHECK?.trim().toLowerCase() !== "true" || !mlApiUrl) return undefined;
  return (text: string, signal?: AbortSignal) => requestUzbekWarnings({ text, mlApiUrl, signal });
}

export function configuredModel() {
  const requested = process.env.GEMINI_MODEL?.trim();
  return requested && ALLOWED_GEMINI_MODELS.has(requested)
    ? requested
    : DEFAULT_GEMINI_MODEL;
}

/** Enough for the chat, which has no web search. */
export function isGeminiConfigured() {
  return isEnabled() && Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function isGeminiReviewConfigured() {
  return isGeminiConfigured() && Boolean(process.env.TAVILY_API_KEY?.trim());
}

export async function getGeminiAssessment(
  text: string,
  locale: AppLocale = "uz",
  signal?: AbortSignal,
  inputLanguage: TextLanguage = detectTextLanguage(text),
  topic: SearchTopic = "general",
): Promise<GeminiAssessment> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!isEnabled() || !apiKey) return unavailable("not-configured");

  const tavilyApiKey = process.env.TAVILY_API_KEY?.trim();
  if (!tavilyApiKey) return unavailable("search-not-configured");

  return requestAnalysisAssessment({
    text,
    locale,
    inputLanguage,
    topic,
    tavilyApiKey,
    geminiApiKey: apiKey,
    model: configuredModel(),
    backupModel: BACKUP_GEMINI_MODEL,
    secondJudge: true,
    signal,
    wordingCheck: uzbekWordingCheck(),
  });
}
