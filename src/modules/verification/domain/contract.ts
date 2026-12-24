// The words the engine uses for one claim, and the answer of the v2 API. A verdict exists only for a claim that was
// checked, a failure is never a verdict, and nothing here is a percentage.
import type { AnalysisResponse } from "../client/analyze-text.ts";
import type { ClaimFinding } from "./finding.ts";

export const CHECK_CONTRACT_VERSION = "rufact-check-v2";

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

/**
 * Whether somebody said what a claim reports. Apart from the verdict, which is about what was said. "not-found" never
 * means that it was made up.
 */
export type Authenticity = "primary" | "secondary-only" | "not-found" | "denied";

/** Labels of the independent outcome reports (`scripts/evaluate-verification.mjs`). */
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

/** What a source may be for one claim (`authority.ts`). */
export type Standing = "primary" | "official" | "secondary" | "context" | "related-check";

export type ClaimType =
  | "official_decision"
  | "official_statistic"
  | "official_statement"
  | "event"
  | "quote"
  | "scientific"
  | "other";

export interface CheckResult {
  contract: typeof CHECK_CONTRACT_VERSION;
  /** UUID v4. */
  checkId: string;
  /** ISO timestamp, server clock. */
  createdAt: string;
  /** The same answer the website gets for this text. */
  analysis: AnalysisResponse;
  /** The engine's own words for each claim of that answer. They say more than its public labels. Empty when nothing was checked. */
  findings: ClaimFinding[];
}
