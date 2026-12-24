// What the engine asks of the outside world. `server/check.ts` fills these ports with the real services.
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { SearchTopic } from "#src/shared/search-topics.ts";
import type { Lang } from "#src/modules/language/domain/rules/index.ts";
import type { GeminiAssessment, GeminiAssessmentComplete, TavilyEvidence } from "../domain/assessment.ts";
import type { ClaimDetail } from "../domain/finding.ts";
import type { EvidenceRoute } from "./evidence/route.ts";
import type { SecondSearchLanguage } from "./second-search.ts";

type FetchImplementation = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type TavilyFailureReason =
  | "search-rate-limited"
  | "no-search-results"
  | "search-error";

export type TavilySearchResult =
  | { ok: true; evidence: TavilyEvidence }
  | { ok: false; reason: TavilyFailureReason };

export interface TavilyRequest {
  text: string;
  locale?: AppLocale;
  apiKey: string;
  timeoutMs?: number;
  fetchImpl?: FetchImplementation;
  signal?: AbortSignal;
  // Server-owned ranking hints; prefer keeps the wider web searchable.
  preferredDomains?: readonly string[];
  topic?: SearchTopic;
  /** Told when the service itself is down or refuses everybody, whatever was asked. */
  onOutage?: () => void;
}

export interface JudgeRequest {
  text: string;
  locale?: AppLocale;
  apiKey: string;
  model: string;
  evidence: TavilyEvidence;
  timeoutMs?: number;
  fetchImpl?: FetchImplementation;
  signal?: AbortSignal;
  topic?: SearchTopic;
  /** The search preferred Uzbek sites; the model is told it is only a ranking. */
  uzbekSources?: boolean;
  /** The same for the list with the international sites. */
  internationalSources?: boolean;
  /** The sources that are encyclopedia pages, by id. */
  referenceIds?: readonly string[];
  /** Which sources are official tables that the site read itself. */
  officialIds?: readonly string[];
  /** Which sources are provisions of legal acts that two people checked. */
  actIds?: readonly string[];
  /** Why the wording looks like a rumour or scam: fixed phrases from uzbek-style-core. */
  wordingWarnings?: readonly string[];
  /** The language of the text. Its pack reads the text's numbers and negations when a confirmation is checked by code. */
  language?: Lang;
  /**
   * The last answer that will be asked for. A verdict with no passage behind it is then kept as
   * "not confirmed" instead of losing the whole answer.
   */
  acceptUnquoted?: boolean;
  /**
   * Asks the judge for two more things about each claim: a comparison with the event the passages describe, part by
   * part, and whether the claim is outdated or misleading. Off until it is measured: it changes the prompt of every text.
   */
  compareEvents?: boolean;
  /** The day the text's "today" means, YYYY-MM-DD. The judge is told it when the text counts from it. */
  today?: string;
  /** `today` is the day the text was posted, not the day of the check. */
  posted?: boolean;
  /** Told what the public answer has no field for: what was found about a reported statement, and why a claim is open. */
  detail?: (details: readonly ClaimDetail[]) => void;
  /** Told once per answer what it cost and why it was refused, if it was. For counters: no text. */
  observe?: (seen: JudgeSeen) => void;
  /** Told the HTTP status of the model's answer. */
  onStatus?: (status: number) => void;
}

export type JudgeRefusal = "shape" | "explanation" | "signs" | "claim-shape" | "claim-quote" | "passage" | "unquoted" | "correction" |
  "whole-statement" | "left-out" | "no-json";
export interface JudgeSeen { tokensIn: number; tokensOut: number; refusal?: JudgeRefusal }

export interface SecondJudgeRequest {
  claims: readonly string[];
  evidence: TavilyEvidence;
  apiKey: string;
  /** Today, as the claim's "now". */
  today: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: (input: string, init: RequestInit) => Promise<Response>;
}

export interface QueryRequest {
  claim: string;
  /** The language the claim is in. */
  from: Lang;
  language: SecondSearchLanguage;
  apiKey: string;
  model: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: TavilyRequest["fetchImpl"];
}

/** The services one check needs. Each reports a failure in its answer; none of them throws. */
export interface CheckServices {
  search: (request: Omit<TavilyRequest, "preferredDomains">, route: EvidenceRoute) => Promise<TavilySearchResult>;
  judge: (request: JudgeRequest) => Promise<GeminiAssessment>;
  /** The ids of "false" claims that the sources do not really contradict. */
  doubt: (assessment: GeminiAssessmentComplete, request: Omit<SecondJudgeRequest, "claims">) =>
    Promise<{ doubtful: string[]; asked: number; answered: number }>;
  writeQuery: (request: QueryRequest) => Promise<string | null>;
}
