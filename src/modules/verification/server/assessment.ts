import "server-only";

import { after } from "next/server";

import histories from "../../../../data/facts/histories.json";
import type { GeminiReviewUnavailable } from "../domain/source-review.ts";
import { mlServiceUrl } from "../domain/ml-service-url.ts";
import { BACKUP_GEMINI_MODEL, DEFAULT_GEMINI_MODEL } from "../domain/models.ts";
import type { GeminiAssessment } from "../domain/assessment.ts";
import { requestAnalysisAssessment } from "./check.ts";
import { checkLedger } from "../application/credit-ledger.ts";
import { createCircuit } from "../application/circuit.ts";
import { answerRate } from "./table-answer.ts";
import { reviewedFactsProvider } from "../application/evidence/reviewed-facts.ts";
import { OFFICIAL_PROVIDERS } from "../infrastructure/official-figures.ts";
import { takeFromPaidPool } from "#src/modules/billing/server/plan-gate.ts";
import { reserveMonthlyCredit, reserveSecondSearch } from "#src/platform/rate-limit.ts";
import { languageLabel } from "../application/counters.ts";
import { telemetryBatch } from "../infrastructure/telemetry.ts";
import { requestUzbekWarnings } from "../infrastructure/uzbek-wording.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { detectTextLanguage, type TextLanguage } from "#src/modules/language/domain/detection/text-language.ts";
import { findingOf, type ClaimFinding } from "../domain/finding.ts";
import type { SearchTopic } from "#src/shared/search-topics.ts";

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
  const mlApiUrl = mlServiceUrl(process.env);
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
const secondSearchOn = () => process.env.SECOND_SEARCH_ENABLED?.trim().toLowerCase() !== "false";

const PROVIDERS = [...OFFICIAL_PROVIDERS, reviewedFactsProvider(histories)];

/** Shared by the checks of one running instance. It knows services, never visitors or texts. */
const circuit = createCircuit();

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
  route?: "web" | "bot" | "api";
  /** Told the engine's own words for each claim of the final answer. */
  findings?: (findings: readonly ClaimFinding[]) => void;
  /** The day a forwarded post was published, as Telegram states it. */
  postedOn?: string;
  /** The check was counted in the paid pool, so a second search is counted there too. */
  paid?: boolean;
}

/**
 * The "fast" check: a text that only states an official rate is answered by the bank's own table. Callers ask this
 * before they count a source check, because it takes no search credit and no model. Null: the usual check has to decide.
 */
export async function getTableAssessment(text: string, locale: AppLocale, { signal, postedOn, route = "web", findings }: Pick<AssessmentOptions, "postedOn" | "route" | "findings"> & { signal?: AbortSignal } = {}): Promise<GeminiAssessment | null> {
  const inputLanguage = detectTextLanguage(text);
  const started = performance.now();
  const answer = await answerRate({ text, language: inputLanguage === "unknown" ? locale : inputLanguage, signal, postedOn }, locale, circuit).catch(() => null);
  if (!answer) return null;
  findings?.(answer.claims.map(claim => findingOf(claim)));
  const counters = telemetryBatch();
  const ms = performance.now() - started;
  counters.record("official", "decided", ms);
  counters.record("check", `${route}-${languageLabel(inputLanguage, text)}-${answer.label.toLowerCase()}`, ms);
  afterAnswer(counters.flush);
  return answer;
}

export async function getGeminiAssessment(
  text: string,
  locale: AppLocale = "uz",
  signal?: AbortSignal,
  inputLanguage: TextLanguage = detectTextLanguage(text),
  topic: SearchTopic = "general",
  { deadlineAt, route = "web", paid = false, postedOn, findings }: AssessmentOptions = {},
): Promise<GeminiAssessment> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!isEnabled() || !apiKey) return unavailable("not-configured");

  const tavilyApiKey = process.env.TAVILY_API_KEY?.trim();
  if (!tavilyApiKey) return unavailable("search-not-configured");

  const deep = secondSearchOn();
  const ledger = checkLedger(deep ? "deep" : "standard", {
    first: () => reserveMonthlyCredit(),
    further: () => reserveSecondSearch(paid ? takeFromPaidPool : undefined),
  });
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
    postedOn,
    reserveCredit: ledger.reserve,
    secondSearch: deep ? { model: BACKUP_GEMINI_MODEL, reserveCredit: ledger.reserve } : undefined,
    providers: PROVIDERS,
    circuit,
    findings,
    record: counters.record,
    count: counters.count,
  });
  const verdict = assessment.status === "complete" ? assessment.label.toLowerCase() : "unavailable";
  counters.record("check", `${route}-${languageLabel(inputLanguage, text)}-${verdict}`, performance.now() - started);
  afterAnswer(counters.flush);
  return assessment;
}
