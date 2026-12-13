// The v5 verification contract (ALGORITHM.md §14.1). Shared by the server, the client sanitiser and reports.
//
// Invariants carried by the shape itself: no percentages, no LLM certainty or rationale and no free LLM
// text; a verdict exists only for CHECKED claims; reasons come from a closed list; the statistical style
// signal never affects a verdict (affectsVerdict is the literal false).

export const VERIFY_CONTRACT_VERSION = "rufact-verify-v5.0";

export const MAX_CLAIMS = 16;
export const MAX_SOURCES = 24;
export const MAX_QUERIES = 16;
export const MAX_RELATED_CHECKS = 3;
export const MAX_EVIDENCE_PER_CLAIM = 4;

export const CLAIM_VERDICTS = [
  "SUPPORTED",
  "CONTRADICTED",
  "PARTIALLY_TRUE",
  "MISLEADING",
  "OUTDATED",
  "CONFLICTING",
  "UNVERIFIED",
] as const;
export type ClaimVerdict = (typeof CLAIM_VERDICTS)[number];

export const CLAIM_STATUSES = ["CHECKED", "OPINION", "NOT_CHECKED", "UNAVAILABLE"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** Headline rules in priority order (§13.4). */
export const HEADLINES = [
  "UNAVAILABLE",
  "OPINION_ONLY",
  "CONTAINS_FALSE",
  "CONTAINS_INACCURACY",
  "MISLEADING",
  "CONFLICTING",
  "OUTDATED",
  "SUPPORTED",
  "PARTLY_VERIFIED",
  "UNVERIFIED",
] as const;
export type Headline = (typeof HEADLINES)[number];

export const STANDINGS = ["primary", "official", "secondary", "context", "related-check"] as const;
export type Standing = (typeof STANDINGS)[number];

/** Only real stages are reported: each one wraps a real provider call (withStage). */
export const STAGE_NAMES = ["extract", "rates", "search", "read", "assess"] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export const CLAIM_KINDS = ["FACTUAL", "OPINION", "PREDICTION", "QUESTION", "OTHER"] as const;
export type ClaimKind = (typeof CLAIM_KINDS)[number];

export const CLAIM_TYPES = [
  "official_decision",
  "official_statistic",
  "official_statement",
  "event",
  "quote",
  "scientific",
  "other",
] as const;
export type ClaimType = (typeof CLAIM_TYPES)[number];

export const SEARCH_ROUNDS = ["R1", "R2", "R3", "Q_exact", "Q_cross"] as const;
export type SearchRound = (typeof SEARCH_ROUNDS)[number];

/** UNVERIFIED always carries one of these (§12.4). */
export const UNVERIFIED_REASONS = [
  "no-sources",
  "no-relevant-passage",
  "page-not-read",
  "no-primary-source",
  "no-government-channel",
  "no-second-group",
  "number-not-in-evidence",
  "date-not-in-evidence",
  "date-mismatch",
  "polarity-veto",
  "denial-veto",
  "unreported-conflict",
  "evidence-may-be-outdated",
  "evidence-older-than-claim",
  "document-found-not-read",
  "date-ambiguous",
  "precision-too-coarse",
  "unit-ambiguous",
  "quote-not-found",
  "insufficient-coverage",
  "snapshot-mismatch",
  "model-unverified",
] as const;

/** Notes on checked claims: CBU route (§7) and decisions (§10.5). */
export const CLAIM_NOTE_REASONS = ["number-slightly-off", "as-of-reference-date", "amendments-not-checked"] as const;

/** Headline reasons (§13.4). */
export const HEADLINE_REASONS = [
  "some-checks-unavailable",
  "budget",
  "deadline",
  "cancelled",
  "amendments-not-checked",
  "contains-opinions",
  "uncovered-text",
  "no-checkable-claims",
  "extraction-fallback",
  "as-of-reference-date",
  "statement-made-only",
] as const;

/** UNAVAILABLE: a provider failed. Never evidence for or against a claim (§14.1). */
export const UNAVAILABLE_REASONS = [
  "search-quota",
  "search-rate-limited",
  "search-unavailable",
  "search-invalid-response",
  "assess-unavailable",
  "assess-blocked",
  "rates-unavailable",
  "rates-invalid-response",
  "cancelled",
  "deadline",
] as const;

export const NOT_CHECKED_REASONS = ["budget", "not-checkable", "deadline", "cancelled"] as const;

export type UnverifiedReason = (typeof UNVERIFIED_REASONS)[number];
export type ClaimNoteReason = (typeof CLAIM_NOTE_REASONS)[number];
export type HeadlineReason = (typeof HEADLINE_REASONS)[number];
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number];
export type NotCheckedReason = (typeof NOT_CHECKED_REASONS)[number];
export type ReasonCode = UnverifiedReason | ClaimNoteReason | HeadlineReason | UnavailableReason | NotCheckedReason;

/** The closed list of reason codes, without duplicates. A code outside it makes a response invalid. */
export const REASON_CODES: readonly ReasonCode[] = Object.freeze([
  ...new Set<ReasonCode>([
    ...UNVERIFIED_REASONS,
    ...CLAIM_NOTE_REASONS,
    ...HEADLINE_REASONS,
    ...UNAVAILABLE_REASONS,
    ...NOT_CHECKED_REASONS,
  ]),
]);

const REASON_CODE_SET: ReadonlySet<string> = new Set(REASON_CODES);

export function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === "string" && REASON_CODE_SET.has(value);
}

export type VerifyLanguage = "uz" | "ru" | "en" | "unknown";
export type InputScript = "latin1995" | "latin2026" | "cyrillic" | "mixed" | "other";
export type VerifyProfileName = "lite" | "full" | "fast";

export interface VerificationQuery {
  claimId: string;
  text: string;
  round: SearchRound;
  mode: "restrict" | "prefer" | "none";
}

export interface RelatedCheck {
  url: string;
  title: string;
  registryId: string;
}

export interface PipelineStage {
  stage: StageName;
  state: "done" | "failed" | "skipped";
}

export interface VerificationResultV5 {
  contract: typeof VERIFY_CONTRACT_VERSION;
  /** UUID v4. */
  checkId: string;
  /** ISO timestamp, server clock. */
  createdAt: string;
  /** YYYY-MM-DD in Asia/Tashkent (or the forward_origin date of a forwarded Telegram post). */
  referenceDate: string;
  referenceSource: "site" | "telegram-forward";
  input: { language: VerifyLanguage; script: InputScript; length: number; hiddenChars: number };
  headline: { value: Headline; scope: "complete" | "partial"; reasons: ReasonCode[] };
  coverage: {
    complete: boolean;
    letters: number;
    uncoveredLetters: number;
    claimsExtracted: number;
    claimsChecked: number;
    claimsNotChecked: number;
    claimsUnavailable: number;
    /** Candidate spans omitted because the output cap was reached. Never counted as checked. */
    claimsOmitted: number;
    quotesRejected: number;
  };
  /** At most MAX_CLAIMS. */
  claims: ClaimResultV5[];
  /** At most MAX_SOURCES. */
  sources: SourceV5[];
  /** At most MAX_QUERIES. */
  queries: VerificationQuery[];
  /** At most MAX_RELATED_CHECKS; never evidence. */
  relatedChecks: RelatedCheck[];
  pipeline: {
    profile: VerifyProfileName;
    extraction: "llm" | "fallback";
    partial: boolean;
    deadlineHit: boolean;
    stages: PipelineStage[];
    versions: { prompt: string; registry: string };
  };
  /** Present only when STATISTICAL_SIGNAL_PUBLIC=true (decision D1). */
  statisticalAssessment?: StatisticalAssessmentV5;
}

export interface ClaimEvidenceV5 {
  sourceId: string;
  kind: "quote" | "data";
  quote: string;
  displayQuote: string;
  displayNotes: "hidden-characters"[];
  stance: "supports" | "refutes" | "context";
  provenance: "page" | "snippet" | "api";
  standing: Standing;
  group: string | null;
  mismatch: "number" | "date" | "polarity" | null;
}

export interface ClaimCorrectionV5 {
  kind: "number" | "date";
  claimed: string;
  source: string;
  sourceId: string;
  asOf: string | null;
}

export interface ClaimResultV5 {
  /** "c1".."c16". */
  id: string;
  /** Original substring of the text the user sent. */
  quote: string;
  /** The quote without bidi controls and invisible characters. */
  displayQuote: string;
  displayNotes: "hidden-characters"[];
  /** UTF-16 offsets in the sent (trimmed) text. */
  span: { start: number; end: number };
  kind: ClaimKind;
  claimType: ClaimType;
  topic: string;
  jurisdiction: string;
  language: VerifyLanguage;
  /** Registry id of the organisation the claim is attributed to, resolved on the base key tier only. */
  attributedTo: string | null;
  retyped: boolean;
  route: "search" | "cbu" | "decree" | "facts" | "none";
  status: ClaimStatus;
  /** Not null exactly when status is "CHECKED". */
  verdict: ClaimVerdict | null;
  basis: "evidence" | "judgment" | "deterministic" | null;
  scope: "claim" | "statement-made";
  /** Independent of the factual verdict. Absence of a quotation never means it was fabricated. */
  authenticity?: "primary" | "secondary-only" | "not-found" | "denied";
  /** Comparison date for an undated claim (CBU route). */
  asOf: string | null;
  reasons: ReasonCode[];
  /** Validated evidence only; at most MAX_EVIDENCE_PER_CLAIM. */
  evidence: ClaimEvidenceV5[];
  /** Generated by code only, never by a model. */
  correction: ClaimCorrectionV5 | null;
}

export interface SourceV5 {
  id: string;
  url: string;
  displayHost: string;
  title: string;
  registryId: string | null;
  group: string | null;
  standing: Standing;
  publishedDate: string | null;
  dateOrigin: "text" | "provider" | "url" | "unknown";
  origin: "tavily" | "cbu" | "telegram-forward" | "reviewed-snapshot";
}

export interface StatisticalAssessmentV5 {
  kind: "writing-style";
  language: "ru" | "en";
  direction: "style-risk" | "style-neutral";
  modelVersion: string;
  affectsVerdict: false;
}
