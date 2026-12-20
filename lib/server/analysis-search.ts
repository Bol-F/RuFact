import type { AppLocale } from "../i18n";
import type { SearchTopic } from "../search-topics";
import type { TextLanguage } from "../text-language";
import { requestGeminiAssessment, type GeminiAssessment } from "./gemini-review-core.ts";
import { requestTavilyEvidence, type TavilyRequest } from "./tavily-search.ts";
import { recordTelemetry, type TelemetrySink } from "./telemetry.ts";
import { preferredSourceDomains, prefersUzbekSources } from "./uzbek-sources.ts";

/**
 * Search for the text analyzer. `locale` is the language of the text (or of
 * the interface when the text's language is unknown): an Uzbek text, Latin or
 * Cyrillic, prefers Uzbek official and news sites; Russian and English texts
 * prefer those and a few international ones. One search, the wider web included.
 */
export function requestAnalysisEvidence(request: Omit<TavilyRequest, "preferredDomains">) {
  return requestTavilyEvidence({
    ...request,
    preferredDomains: preferredSourceDomains(request.locale),
  });
}

export interface AnalysisAssessmentRequest {
  text: string;
  /** Interface language: the language of the explanations. */
  locale: AppLocale;
  /** Detected language of the text. */
  inputLanguage: TextLanguage;
  topic?: SearchTopic;
  tavilyApiKey: string;
  geminiApiKey: string;
  model: string;
  signal?: AbortSignal;
  fetchImpl?: TavilyRequest["fetchImpl"];
  /** Text-free counters; defaults to Redis, tests inject their own. */
  record?: TelemetrySink;
  /** Asked for Uzbek texts only: why the wording looks like a rumour or scam. */
  wordingCheck?: (text: string, signal?: AbortSignal) => Promise<string[]>;
}

/** The route is cut at 30 s and the browser at 32 s: leave room for ML, parsing and the response. */
const TOTAL_BUDGET_MS = 26_000;
const GEMINI_MIN_MS = 8_000;
const GEMINI_MAX_MS = 24_000;

function note(record: TelemetrySink, ...args: Parameters<TelemetrySink>) {
  try {
    record(...args);
  } catch {
    // Counters never change an answer.
  }
}

/** The model gets whatever the search left of the budget, not a fixed slice. */
export function geminiTimeoutFor(elapsedMs: number) {
  const left = TOTAL_BUDGET_MS - (Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0);
  return Math.min(GEMINI_MAX_MS, Math.max(GEMINI_MIN_MS, Math.floor(left)));
}

/**
 * One analyzer check: a search, then the model's assessment of the claims
 * against what the search returned. The search language is decided once, so
 * the model is told about the Uzbek ranking only when the search used it.
 */
export async function requestAnalysisAssessment({
  text, locale, inputLanguage, topic = "general", tavilyApiKey, geminiApiKey, model, signal, fetchImpl, record = recordTelemetry,
  wordingCheck,
}: AnalysisAssessmentRequest): Promise<GeminiAssessment> {
  // Search in the text's own language; the interface language only stands in
  // when the text's language is unknown.
  const searchLanguage = inputLanguage === "unknown" ? locale : inputLanguage;
  const searchStart = performance.now();
  // Beside the search, so it costs no extra time. It never fails a check.
  const wording = inputLanguage === "uz" && wordingCheck ? wordingCheck(text, signal).catch(() => []) : undefined;
  const search = await requestAnalysisEvidence({ text, locale: searchLanguage, apiKey: tavilyApiKey, signal, topic, fetchImpl });
  const searchMs = performance.now() - searchStart;
  note(record, "search", search.ok ? "ok" : search.reason, searchMs);
  if (!search.ok) return { status: "unavailable", provider: "gemini", reason: search.reason };
  const wordingWarnings = await wording;
  const geminiStart = performance.now();
  const ask = () => requestGeminiAssessment({
    text,
    apiKey: geminiApiKey,
    model,
    evidence: search.evidence,
    locale,
    signal,
    topic,
    fetchImpl,
    timeoutMs: geminiTimeoutFor(performance.now() - searchStart),
    uzbekSources: prefersUzbekSources(searchLanguage),
    internationalSources: !prefersUzbekSources(searchLanguage),
    wordingWarnings,
    checkYears: inputLanguage === "uz",
  });
  let assessment = await ask();
  // One more try for a broken or failed reply (not for quota or timeout), only while the budget still allows it.
  if (assessment.status === "unavailable" && (assessment.reason === "invalid-response" || assessment.reason === "upstream-error") &&
      !signal?.aborted && TOTAL_BUDGET_MS - (performance.now() - searchStart) >= GEMINI_MIN_MS) {
    assessment = await ask();
  }
  note(record, "gemini", assessment.status === "unavailable" ? assessment.reason : "ok", performance.now() - geminiStart);
  return assessment;
}
