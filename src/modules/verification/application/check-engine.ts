import type { GeminiReviewUnavailable } from "../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { SearchTopic } from "#src/shared/search-topics.ts";
import type { TextLanguage } from "#src/modules/language/domain/detection/text-language.ts";
import { requestGeminiAssessment, withdrawContradictions, type GeminiAssessment } from "../infrastructure/gemini-judge.ts";
import type { CreditDecision } from "./credit-ledger.ts";
import { isRequestFault, type Circuit } from "./circuit.ts";
import { askProviders, dayOf, type EvidencePage, type EvidenceProvider, type Question } from "./evidence/provider.ts";
import { evidenceRoute, type EvidenceRoute } from "./evidence/route.ts";
import { tashkentDate } from "#src/shared/dates.ts";
import { findingOf, type ClaimDetail, type ClaimFinding } from "../domain/finding.ts";
import { searchQuery } from "./search-query.ts";
import { doubtfulContradictions } from "../infrastructure/second-judge.ts";
import { mergeEvidence, nextLanguage, openClaim, writeSearchQuery, type QueryRequest, type SecondSearchLanguage } from "../infrastructure/second-search.ts";
import { requestTavilyEvidence, type TavilyEvidence, type TavilyRequest, type TavilySearchResult } from "../infrastructure/tavily-search.ts";
import { safeSourceHref } from "../domain/claim-evidence.ts";
import { languageLabel, recordTelemetry, type AmountSink, type TelemetrySink } from "../infrastructure/telemetry.ts";

/**
 * Search for the text analyzer. `locale` is the language of the text (or of the interface when the text's language is
 * unknown). Which sites rank higher depends on what the text is about, not on its language: Uzbek official and news
 * sites for Uzbekistan, those and a few international ones for the rest. One search, the wider web included.
 */
export function requestAnalysisEvidence(request: Omit<TavilyRequest, "preferredDomains">, route: EvidenceRoute = evidenceRoute(request.text, tashkentDate(Date.now()))) {
  return requestTavilyEvidence({ ...request, preferredDomains: route.preferredDomains });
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
  /** Text-free amounts: credits, tokens, refused answers, coverage. */
  count?: AmountSink;
  /** Asked for Uzbek texts only: why the wording looks like a rumour or scam. */
  wordingCheck?: (text: string, signal?: AbortSignal) => Promise<string[]>;
  /** Asked beside the web search, at no credit: official tables, an encyclopedia. Each decides whether the text is for it. */
  providers?: readonly EvidenceProvider[];
  /** Asked before anything is spent: a text that is nothing but an exchange rate is answered by the bank's table. */
  answerFromTable?: (question: Question, locale: AppLocale) => Promise<GeminiAssessment | null>;
  /**
   * When the answer has to be ready, on the `performance.now()` clock. The caller sets it when its request arrives, so
   * that slow guards before the search shorten the check instead of pushing it past the point where the route is cut.
   */
  deadlineAt?: number;
  /** Remembers which services have just failed several times in a row. They are left alone for a minute. */
  circuit?: Circuit;
  /** Asked before every search. Anything but "ok" stops that search: no credit is spent that was not reserved. */
  reserveCredit?: () => Promise<CreditDecision>;
  /** The day the text was posted, when Telegram itself says so. Its "today" and "yesterday" count from that day. */
  postedOn?: string;
  /** Asks the judge to compare events part by part and to name outdated and misleading claims. Off until measured. */
  compareEvents?: boolean;
  /** Told the engine's own words for each claim of the final answer, which say more than the public labels. */
  findings?: (findings: readonly ClaimFinding[]) => void;
  /** One more search in another language when the first one led to no verdict. */
  secondSearch?: SecondSearch;
}

export interface SecondSearch {
  /** Chosen by the text's language and subject (`nextLanguage`) unless a measurement fixes it. */
  language?: SecondSearchLanguage;
  /** Takes a credit from the day's shared allowance too: the caller's limits counted one search only. */
  reserveCredit: () => Promise<CreditDecision>;
  /** Which model writes the query. It has its own free limit, apart from the judge's. */
  model: string;
  writeQuery?: (request: QueryRequest) => Promise<string | null>;
}

export type { CreditDecision } from "./credit-ledger.ts";

/** The client accepts at most eight sources: six from the web search and two pages of a direct lookup. */
const MAX_SOURCES = 8;
const MAX_REFERENCE_PAGES = 2;
/** The browser refuses a source whose title is longer. */
const MAX_SOURCE_TITLE_LENGTH = 240;

/** Adds reference pages after the search results. A page the search already returned is not added twice. */
export function withReferencePages(evidence: TavilyEvidence, pages: readonly EvidencePage[]): TavilyEvidence {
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
    if (sources.length === MAX_SOURCES || sources.length - evidence.sources.length === MAX_REFERENCE_PAGES || known.has(address(page.url))) continue;
    known.add(address(page.url));
    sources.push({ id: `source-${sources.length + 1}`, title: page.title, url: page.url, content: page.content });
  }
  return { ...evidence, sources };
}

/** The route is cut at 30 s and the browser at 32 s: leave room for ML, parsing and the response. */
const TOTAL_BUDGET_MS = 26_000;
const GEMINI_MIN_MS = 8_000;
const GEMINI_MAX_MS = 24_000;
/** A search and an answer do not fit into less. A check that starts so late would only spend a credit. */
const CHECK_MIN_MS = 6_000;
/** The query, the search and the answer took about 5 s together when they were measured. */
const SECOND_SEARCH_MIN_MS = 9_000;
const SEARCH_SERVICE = "tavily";
/** The search's own limit (`tavily-search.ts`). */
const SEARCH_MAX_MS = 8_000;
/** The fastest recorded answers take about 2 s. */
const ANSWER_MIN_MS = 3_000;

function note(record: TelemetrySink, ...args: Parameters<TelemetrySink>) {
  try {
    record(...args);
  } catch {
    // Counters never change an answer.
  }
}

function tally(count: AmountSink | undefined, ...args: Parameters<AmountSink>) {
  try {
    count?.(...args);
  } catch {
    // Counters never change an answer.
  }
}

const unread: Record<AppLocale, Partial<Record<EvidenceProvider["id"], string>>> = {
  uz: { "cbu-rate": "Markaziy bankning kurs jadvali hozir ochilmadi, shuning uchun raqam u bilan solishtirilmadi.", population: "Statistika qo‘mitasining aholi jadvali hozir ochilmadi, shuning uchun raqam u bilan solishtirilmadi." },
  ru: { "cbu-rate": "Таблица курсов Центрального банка сейчас не открылась, поэтому число с ней не сверено.", population: "Таблица населения Комитета по статистике сейчас не открылась, поэтому число с ней не сверено." },
  en: { "cbu-rate": "The Central Bank's rate table could not be opened just now, so the number was not compared with it.", population: "The statistics committee's population table could not be opened just now, so the number was not compared with it." },
};
const MAX_EXPLANATION_LENGTH = 1_200;

/** An unsettled answer says which official table could not be read. A settled one stands on its own evidence. */
function withUnread<Result extends Extract<GeminiAssessment, { status: "complete" }>>(assessment: Result, failed: readonly EvidenceProvider["id"][], locale: AppLocale): Result {
  const notes = failed.flatMap(id => unread[locale][id] ?? []);
  const explanation = [assessment.explanation, ...notes].join(" ");
  return assessment.label !== "UNSURE" || !notes.length || explanation.length > MAX_EXPLANATION_LENGTH ? assessment : { ...assessment, explanation };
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
  text, locale, inputLanguage, topic = "general", tavilyApiKey, geminiApiKey, model, signal, fetchImpl, record = recordTelemetry, count,
  wordingCheck, providers = [], answerFromTable, backupModel, secondJudge = false, deadlineAt = Infinity, reserveCredit, secondSearch, compareEvents = false, findings, postedOn, circuit,
}: AnalysisAssessmentRequest): Promise<GeminiAssessment> {
  const refused = (reason: GeminiReviewUnavailable["reason"]): GeminiAssessment => ({ status: "unavailable", provider: "gemini", reason });
  /** What the caller still allows, whatever this check has used itself. */
  const untilDeadline = () => deadlineAt - performance.now();
  if (signal?.aborted || untilDeadline() < CHECK_MIN_MS) return refused("timeout");
  // Search in the text's own language; the interface language only stands in
  // when the text's language is unknown.
  const searchLanguage = inputLanguage === "unknown" ? locale : inputLanguage;
  const question: Question = { text, language: searchLanguage, signal, fetchImpl, postedOn };
  const tableStart = performance.now();
  const fromTable = await answerFromTable?.(question, locale).catch(() => null);
  if (fromTable?.status === "complete") {
    note(record, "official", "decided", performance.now() - tableStart);
    findings?.(fromTable.claims.map(claim => findingOf(claim)));
    tally(count, "coverage", `${languageLabel(searchLanguage, text)}-${fromTable.coverage}`, 1);
    return fromTable;
  }
  // A search that has just failed for everybody is not asked again at once, and no credit is taken for it.
  const searchable = circuit?.allows(SEARCH_SERVICE) ?? true;
  if (reserveCredit && searchable) {
    const credit = await reserveCredit().catch(() => "unavailable" as const);
    if (credit !== "ok") return refused(credit === "used-up" ? "search-rate-limited" : "search-error");
  }
  const today = dayOf(question);
  const route = evidenceRoute(text, today);
  /** One search. The circuit is told how the service is; what only this question or this visitor caused is not counted. */
  const searchFor = async (request: Pick<TavilyRequest, "text" | "locale" | "timeoutMs">) => {
    const result = await requestAnalysisEvidence({
      ...request, apiKey: tavilyApiKey, signal, topic, fetchImpl, onOutage: () => circuit?.report(SEARCH_SERVICE, false),
    }, route);
    if (result.ok || result.reason === "no-search-results") circuit?.report(SEARCH_SERVICE, true);
    return result;
  };
  const searchStart = performance.now();
  const left = () => Math.min(TOTAL_BUDGET_MS - (performance.now() - searchStart), untilDeadline());
  // Beside the search, so it costs no extra time. It never fails a check.
  const wording = inputLanguage === "uz" && wordingCheck ? wordingCheck(text, signal).catch(() => []) : undefined;
  // Also beside the search. Each has its own short time limit, and one that breaks is reported as failed.
  const asked = askProviders(providers, question, circuit);
  const search: TavilySearchResult = searchable ? await searchFor({
    text, locale: searchLanguage,
    ...(untilDeadline() - ANSWER_MIN_MS < SEARCH_MAX_MS ? { timeoutMs: Math.max(1, Math.floor(untilDeadline() - ANSWER_MIN_MS)) } : {}),
  }) : { ok: false, reason: "search-error" };
  const searchMs = performance.now() - searchStart;
  const language = languageLabel(searchLanguage, text);
  if (searchable) tally(count, "credits", language, 1);
  note(record, "search", search.ok ? "ok" : searchable ? search.reason : "paused", searchMs);
  const wordingWarnings = await wording;
  const { official, act, reference: pages, failed, outcomes } = await asked;
  for (const { id, outcome } of outcomes) note(record, "official", `${id}-${outcome}`, 0);

  const detailsOf = new Map<GeminiAssessment, readonly ClaimDetail[]>();

  /** The judge's answer about these sources, with one more try where that can help and a second look at a "false". */
  async function judge(found: TavilyEvidence, references: readonly EvidencePage[] = []): Promise<GeminiAssessment> {
    const withTables = withReferencePages(found, official);
    const checked = withReferencePages(withTables, act);
    const evidence = withReferencePages(checked, references);
    const idsAfter = (from: TavilyEvidence, to: TavilyEvidence) => to.sources.slice(from.sources.length).map(source => source.id);
    if (untilDeadline() < ANSWER_MIN_MS) return refused("timeout");
    const geminiStart = performance.now();
    let details: readonly ClaimDetail[] = [];
    const kept = (assessment: GeminiAssessment) => { detailsOf.set(assessment, details); return assessment; };
    const ask = async (last = false, askedModel = model) => {
      const timeoutMs = Math.max(1, Math.min(geminiTimeoutFor(performance.now() - searchStart), Math.floor(untilDeadline())));
      let refusedRequest = false;
      const answer = await askJudge(last, askedModel, timeoutMs, status => { refusedRequest = isRequestFault(status); });
      // The service answered that this one request is wrong. That says nothing about the next visitor's.
      if (refusedRequest) return answer;
      const down = answer.status === "unavailable" && (answer.reason === "rate-limited" || answer.reason === "upstream-error" || answer.reason === "timeout");
      // A visitor who left, or an answer given less than the usual time, says nothing about the model.
      if (!down) circuit?.report(askedModel, true);
      else if (!signal?.aborted && (answer.reason !== "timeout" || timeoutMs >= GEMINI_MIN_MS)) circuit?.report(askedModel, false);
      return answer;
    };
    const askJudge = (last: boolean, askedModel: string, timeoutMs: number, onStatus: (status: number) => void) => requestGeminiAssessment({
      text,
      apiKey: geminiApiKey,
      model: askedModel,
      evidence,
      locale,
      signal,
      topic,
      fetchImpl,
      timeoutMs,
      uzbekSources: route.scope === "local",
      internationalSources: route.scope !== "local",
      wordingWarnings,
      officialIds: idsAfter(found, withTables),
      actIds: idsAfter(withTables, checked),
      referenceIds: idsAfter(checked, evidence),
      language: searchLanguage,
      acceptUnquoted: last,
      compareEvents,
      today,
      posted: postedOn !== undefined,
      detail: seen => { details = seen; },
      onStatus,
      observe: seen => {
        const name = askedModel === model ? "main" : "backup";
        tally(count, "tokens-in", name, seen.tokensIn);
        tally(count, "tokens-out", name, seen.tokensOut);
        if (seen.refusal) tally(count, "refused", seen.refusal, 1);
      },
    });
    const spare = backupModel && backupModel !== model ? backupModel : undefined;
    // A main model that has just failed several times is not waited for again: the backup answers at once.
    let assessment = spare && circuit && !circuit.allows(model) ? refused("upstream-error") : await ask();
    // One more try, only while the budget still allows it. A broken reply is asked again. A model that is down or has
    // used up its limit is not: another model has its own limit, so the backup is asked, where there is one.
    let backup = "";
    if (assessment.status === "unavailable" && !signal?.aborted && left() >= GEMINI_MIN_MS) {
      const down = assessment.reason === "rate-limited" || assessment.reason === "upstream-error";
      if (down && spare) {
        backup = "backup-";
        assessment = await ask(true, spare);
      } else if (assessment.reason === "invalid-response" || assessment.reason === "upstream-error") {
        assessment = await ask(true);
      }
    }
    note(record, "gemini", `${backup}${assessment.status === "unavailable" ? assessment.reason : "ok"}`, performance.now() - geminiStart);
    // Only a "false" is looked at again, and only while there is time. No answer keeps the judge's verdict.
    const judgeMs = left();
    if (secondJudge && assessment.status === "complete" && assessment.label === "FAKE" && judgeMs > 1_000 && !signal?.aborted) {
      const started = performance.now();
      const { doubtful, asked, answered } = await doubtfulContradictions(assessment, {
        evidence, apiKey: geminiApiKey, today, timeoutMs: judgeMs, signal, fetchImpl,
      });
      note(record, "second-judge", answered < asked ? "unavailable" : doubtful.length ? "withdrawn" : "kept", performance.now() - started);
      return kept(withdrawContradictions(assessment, doubtful, locale));
    }
    return kept(assessment);
  }

  /** Null when nothing better than the first result was found, whatever the reason: the first result then stands. */
  async function searchAgain(first: GeminiAssessment, found: TavilyEvidence | null): Promise<GeminiAssessment | null> {
    // "They said it, but it is not true", "they said it, and it is an opinion" and "outdated" are answers, although the
    // public label is "not confirmed".
    const settled = (detailsOf.get(first) ?? []).filter(({ statement, problem }) => problem ||
      statement?.made === "YES" && (statement.content === "CONTRADICTED" || statement.content === "NOT_APPLICABLE")).map(({ id }) => id);
    const claim = secondSearch && inputLanguage !== "unknown" ? openClaim(first, text, settled) : null;
    if (!secondSearch || !claim || signal?.aborted) return null;
    const next = secondSearch.language ?? nextLanguage(searchLanguage, route.scope);
    if (next === searchLanguage) return null;
    const started = performance.now();
    const end = (outcome: string, result: GeminiAssessment | null = null) => {
      note(record, "second-search", outcome, performance.now() - started);
      return result;
    };
    if (left() < SECOND_SEARCH_MIN_MS) return end("no-time");
    if (circuit && !circuit.allows(SEARCH_SERVICE)) return end("paused");
    // The first writer is sometimes overloaded for a moment. The judge's model has its own limit and stands in once.
    let query: string | null = null;
    for (const writer of new Set([secondSearch.model, model])) {
      if (query || signal?.aborted || left() < SECOND_SEARCH_MIN_MS) break;
      query = await (secondSearch.writeQuery ?? writeSearchQuery)({
        claim, from: searchLanguage, language: next, apiKey: geminiApiKey, model: writer, signal, fetchImpl,
      }).catch(() => null);
    }
    if (!query) return end("no-query");
    if (left() < CHECK_MIN_MS || signal?.aborted) return end("no-time");
    if (await secondSearch.reserveCredit().catch(() => "unavailable" as const) !== "ok") return end("no-credit");
    const again = await searchFor({
      text: query, locale: next,
      timeoutMs: Math.max(1, Math.min(SEARCH_MAX_MS, Math.floor(left() - ANSWER_MIN_MS))),
    });
    tally(count, "credits", language, 1);
    if (!again.ok) return end(again.reason);
    const second = await judge(mergeEvidence(found, again.evidence));
    if (second.status === "unavailable") return end("no-answer");
    // Two results without a verdict say the same. The first one is kept, unless there was no first one.
    if (second.label === "UNSURE") return end("still-unsure", first.status === "unavailable" ? second : null);
    return end(second.label.toLowerCase(), second);
  }

  // An official table answers a claim about its figure even when the web search brought nothing.
  const evidence = search.ok ? search.evidence : official.length ? { query: searchQuery(text), sources: [] } : null;
  const first = evidence ? await judge(evidence, search.ok ? pages : []) : refused(search.ok ? "no-search-results" : search.reason);
  let assessment = await searchAgain(first, search.ok ? search.evidence : null) ?? first;
  // The web search broke and the table alone settled nothing. That is a failed check, not "too little evidence".
  if (!search.ok && search.reason !== "no-search-results" && assessment === first && first.status === "complete" && first.label === "UNSURE") {
    assessment = refused(search.reason);
  }
  if (assessment.status === "complete") {
    const known = new Map((detailsOf.get(assessment) ?? []).map(detail => [detail.id, detail]));
    findings?.(assessment.claims.map(claim => findingOf(claim, known.get(claim.id))));
  }
  if (assessment.status === "complete" && failed.length) assessment = withUnread(assessment, failed, locale);
  if (assessment.status === "complete") tally(count, "coverage", `${language}-${assessment.coverage}`, 1);
  return assessment;
}
