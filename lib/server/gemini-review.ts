import "server-only";

import { after } from "next/server";

import type { GeminiReviewUnavailable } from "../gemini-review";
import {
  BACKUP_GEMINI_MODEL,
  DEFAULT_GEMINI_MODEL,
  type GeminiAssessment,
} from "./gemini-review-core";
import { requestAnalysisAssessment, type SecondSearch } from "./analysis-search";
import { answerRate } from "./evidence/rate-answer";
import { OFFICIAL_PROVIDERS } from "./official-figures";
import { takeFromPaidPool } from "./plan-gate";
import { reserveMonthlyCredit, reserveSecondSearch } from "./rate-limit";
import { languageLabel, telemetryBatch } from "./telemetry";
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

/** On unless SECOND_SEARCH_ENABLED=false: a switch to save search credits without a new release. */
function secondSearch(paid: boolean): SecondSearch | undefined {
  if (process.env.SECOND_SEARCH_ENABLED?.trim().toLowerCase() === "false") return undefined;
  // English found more than Russian or as much on every topic measured (docs/MODEL_IMPROVEMENT_PLAN.md, section 4).
  return { language: "en", model: BACKUP_GEMINI_MODEL, reserveCredit: () => reserveSecondSearch(paid ? takeFromPaidPool : undefined) };
}

/** Writes the counters once the answer is out. Outside a request there is no "after", so they are written at once. */
function afterAnswer(work: () => Promise<void>) {
  try {
    after(work);
  } catch {
    void work();
  }
}

export interface AssessmentOptions {
  /** On the `performance.now()` clock: when this check has to be over, counted from the arrival of the request. */
  deadlineAt?: number;
  route?: "web" | "bot";
  /** The check was counted in the paid pool, so a second search is counted there too. */
  paid?: boolean;
}

export async function getGeminiAssessment(
  text: string,
  locale: AppLocale = "uz",
  signal?: AbortSignal,
  inputLanguage: TextLanguage = detectTextLanguage(text),
  topic: SearchTopic = "general",
  { deadlineAt, route = "web", paid = false }: AssessmentOptions = {},
): Promise<GeminiAssessment> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!isEnabled() || !apiKey) return unavailable("not-configured");

  const tavilyApiKey = process.env.TAVILY_API_KEY?.trim();
  if (!tavilyApiKey) return unavailable("search-not-configured");

  const counters = telemetryBatch();
  const started = performance.now();
  const assessment = await requestAnalysisAssessment({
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
    deadlineAt,
    reserveCredit: () => reserveMonthlyCredit(),
    secondSearch: secondSearch(paid),
    providers: OFFICIAL_PROVIDERS,
    answerFromTable: answerRate,
    record: counters.record,
    count: counters.count,
  });
  const verdict = assessment.status === "complete" ? assessment.label.toLowerCase() : "unavailable";
  counters.record("check", `${route}-${languageLabel(inputLanguage, text)}-${verdict}`, performance.now() - started);
  afterAnswer(counters.flush);
  return assessment;
}
