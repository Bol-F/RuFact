import type { AppLocale } from "../i18n";
import type { SearchTopic } from "../search-topics";
import type { TextLanguage } from "../text-language";
import { requestGeminiAssessment, withdrawContradictions, type GeminiAssessment } from "./gemini-review-core.ts";
import { doubtfulContradictions } from "./second-judge.ts";
import { requestTavilyEvidence, type TavilyEvidence, type TavilyRequest } from "./tavily-search.ts";
import type { ReferencePage, ReferenceRequest } from "./wikipedia-search.ts";
import { safeSourceHref } from "../claim-evidence.ts";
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
  /** Asked once when the main model refuses for a used-up limit or is down. It has its own free limit. */
  backupModel?: string;
  /** Asks a scoring model whether the sources really contradict a claim the judge called false. */
  secondJudge?: boolean;
  signal?: AbortSignal;
  fetchImpl?: TavilyRequest["fetchImpl"];
  /** Text-free counters; defaults to Redis, tests inject their own. */
  record?: TelemetrySink;
  /** Asked for Uzbek texts only: why the wording looks like a rumour or scam. */
  wordingCheck?: (text: string, signal?: AbortSignal) => Promise<string[]>;
  /** Asked for Uzbek texts only: encyclopedia pages the web search may have missed. */
  referenceLookup?: (request: ReferenceRequest) => Promise<ReferencePage[]>;
}

/** The client accepts at most eight sources: six from the web search and two reference pages. */
const MAX_REFERENCE_PAGES = 2;
/** The browser refuses a source whose title is longer. */
const MAX_SOURCE_TITLE_LENGTH = 240;

/** Adds reference pages after the search results. A page the search already returned is not added twice. */
export function withReferencePages(evidence: TavilyEvidence, pages: readonly ReferencePage[]): TavilyEvidence {
  // The same page under its mobile address, or with a query or a fragment, is the same page.
  const address = (url: string) => {
    try {
      const parsed = new URL(url);
      return `${parsed.hostname.replace(/\.m\.(?=wikipedia\.org$)/u, ".")}${decodeURIComponent(parsed.pathname)}`.toLowerCase().replace(/\/$/u, "");
    } catch { return url.toLowerCase(); }
  };
  const known = new Set(evidence.sources.map(source => address(source.url)));
  const sources = [...evidence.sources];
  for (const page of pages) {
    // What holds for a search result holds for a page: a title the browser accepts and a safe address.
    if (!page.title.trim() || page.title.length > MAX_SOURCE_TITLE_LENGTH || !safeSourceHref({ id: "candidate", title: page.title, url: page.url })) continue;
    if (sources.length - evidence.sources.length === MAX_REFERENCE_PAGES || known.has(address(page.url))) continue;
    known.add(address(page.url));
    sources.push({ id: `source-${sources.length + 1}`, title: page.title, url: page.url, content: page.content });
  }
  return { query: evidence.query, sources };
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
  wordingCheck, referenceLookup, backupModel, secondJudge = false,
}: AnalysisAssessmentRequest): Promise<GeminiAssessment> {
  // Search in the text's own language; the interface language only stands in
  // when the text's language is unknown.
  const searchLanguage = inputLanguage === "unknown" ? locale : inputLanguage;
  const searchStart = performance.now();
  // Beside the search, so it costs no extra time. It never fails a check.
  const wording = inputLanguage === "uz" && wordingCheck ? wordingCheck(text, signal).catch(() => []) : undefined;
  // Also beside the search. It has its own short time limit and gives nothing rather than fail.
  const reference = inputLanguage === "uz" && referenceLookup ? referenceLookup({ text, signal, fetchImpl }).catch(() => []) : undefined;
  const search = await requestAnalysisEvidence({ text, locale: searchLanguage, apiKey: tavilyApiKey, signal, topic, fetchImpl });
  const searchMs = performance.now() - searchStart;
  note(record, "search", search.ok ? "ok" : search.reason, searchMs);
  if (!search.ok) return { status: "unavailable", provider: "gemini", reason: search.reason };
  const wordingWarnings = await wording;
  const evidence = withReferencePages(search.evidence, (await reference) ?? []);
  const geminiStart = performance.now();
  const ask = (last = false, askedModel = model) => requestGeminiAssessment({
    text,
    apiKey: geminiApiKey,
    model: askedModel,
    evidence,
    locale,
    signal,
    topic,
    fetchImpl,
    timeoutMs: geminiTimeoutFor(performance.now() - searchStart),
    uzbekSources: prefersUzbekSources(searchLanguage),
    internationalSources: !prefersUzbekSources(searchLanguage),
    wordingWarnings,
    referenceIds: evidence.sources.slice(search.evidence.sources.length).map(source => source.id),
    checkYears: inputLanguage === "uz",
    acceptUnquoted: last,
  });
  let assessment = await ask();
  // One more try, only while the budget still allows it. A broken reply is asked again. A model that is down or has
  // used up its limit is not: another model has its own limit, so the backup is asked, where there is one.
  let backup = "";
  if (assessment.status === "unavailable" && !signal?.aborted && TOTAL_BUDGET_MS - (performance.now() - searchStart) >= GEMINI_MIN_MS) {
    const refused = assessment.reason === "rate-limited" || assessment.reason === "upstream-error";
    if (refused && backupModel && backupModel !== model) {
      backup = "backup-";
      assessment = await ask(true, backupModel);
    } else if (assessment.reason === "invalid-response" || assessment.reason === "upstream-error") {
      assessment = await ask(true);
    }
  }
  note(record, "gemini", `${backup}${assessment.status === "unavailable" ? assessment.reason : "ok"}`, performance.now() - geminiStart);
  // Only a "false" is looked at again, and only while there is time. No answer keeps the judge's verdict.
  const left = TOTAL_BUDGET_MS - (performance.now() - searchStart);
  if (secondJudge && assessment.status === "complete" && assessment.label === "FAKE" && left > 1_000 && !signal?.aborted) {
    const started = performance.now();
    const { doubtful, asked, answered } = await doubtfulContradictions(assessment, {
      evidence, apiKey: geminiApiKey, today: new Date().toISOString().slice(0, 10), timeoutMs: left, signal, fetchImpl,
    });
    note(record, "second-judge", answered < asked ? "unavailable" : doubtful.length ? "withdrawn" : "kept", performance.now() - started);
    return withdrawContradictions(assessment, doubtful, locale);
  }
  return assessment;
}
