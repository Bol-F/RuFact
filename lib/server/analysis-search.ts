import type { AppLocale } from "../i18n";
import type { SearchTopic } from "../search-topics";
import type { TextLanguage } from "../text-language";
import { requestGeminiAssessment, type GeminiAssessment } from "./gemini-review-core.ts";
import { requestTavilyEvidence, type TavilyRequest } from "./tavily-search.ts";
import { prefersUzbekSources, UZBEK_PREFERRED_DOMAINS } from "./uzbek-sources.ts";

/**
 * Search for the text analyzer. `locale` is the language of the text (or of
 * the interface when the text's language is unknown): an Uzbek text, Latin or
 * Cyrillic, prefers Uzbek official and news sites in the same single search;
 * Russian and English texts keep the unrestricted search.
 */
export function requestAnalysisEvidence(request: Omit<TavilyRequest, "preferredDomains">) {
  return requestTavilyEvidence({
    ...request,
    preferredDomains: prefersUzbekSources(request.locale) ? UZBEK_PREFERRED_DOMAINS : undefined,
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
}

/**
 * One analyzer check: a search, then the model's assessment of the claims
 * against what the search returned. The search language is decided once, so
 * the model is told about the Uzbek ranking only when the search used it.
 */
export async function requestAnalysisAssessment({
  text, locale, inputLanguage, topic = "general", tavilyApiKey, geminiApiKey, model, signal, fetchImpl,
}: AnalysisAssessmentRequest): Promise<GeminiAssessment> {
  // Search in the text's own language; the interface language only stands in
  // when the text's language is unknown.
  const searchLanguage = inputLanguage === "unknown" ? locale : inputLanguage;
  const search = await requestAnalysisEvidence({ text, locale: searchLanguage, apiKey: tavilyApiKey, signal, topic, fetchImpl });
  if (!search.ok) return { status: "unavailable", provider: "gemini", reason: search.reason };
  return requestGeminiAssessment({
    text,
    apiKey: geminiApiKey,
    model,
    evidence: search.evidence,
    locale,
    signal,
    topic,
    fetchImpl,
    uzbekSources: prefersUzbekSources(searchLanguage),
  });
}
