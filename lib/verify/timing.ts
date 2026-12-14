// Time profiles of the v5 pipeline (ALGORITHM.md §4.3, §20.5). Pure: no environment, no clock.
//
// The profile comes from the route's maxDuration literal: 60 -> short, 120 -> standard, anything else is a
// programming error. The caller passes t0 (entry into the handler) and now; every deadline counts from t0.

export type TimingProfileName = "short" | "standard";
export type TimedVerifyProfile = "lite" | "full";
export type TimedRound = "R1" | "R2";

export interface TimingTimeouts {
  /** Gemini claim extraction (upper bound; see extractionTimeoutMs). */
  readonly extraction: number;
  /** Tavily search, round R1. */
  readonly r1: number;
  /** Tavily search, round R2; null when the profile has no R2. */
  readonly r2: number | null;
  /** Tavily Extract (page reading). */
  readonly extract: number;
  /** Gemini assessment. */
  readonly assess: number;
  /** Structural retry of the assessment; null when the profile never retries. */
  readonly retry: number | null;
}

export interface TimingProfile {
  readonly name: TimingProfileName;
  readonly maxDurationSeconds: 60 | 120;
  /** Browser network timeout. A dropped stream may still be recovered through the result endpoint. */
  readonly clientAbortMs: number;
  /** t0 + softDeadlineMs: no provider call may run past it. */
  readonly softDeadlineMs: number;
  /** No new provider call starts when less than this remains before the soft deadline. */
  readonly minStartMs: number;
  readonly allowedProfiles: readonly TimedVerifyProfile[];
  readonly rounds: readonly TimedRound[];
  /** Flag rounds (R3, Q_exact, Q_cross) need at least this much left; null: never in this profile. */
  readonly flagRoundsMinRemainingMs: number | null;
  /** The structural retry of the assessment needs at least this much left; null: never. */
  readonly structuralRetryMinRemainingMs: number | null;
  readonly timeoutsMs: TimingTimeouts;
  /** Value of Tavily Extract's own `timeout` parameter, in seconds. */
  readonly tavilyExtractTimeoutSeconds: number;
  /** Extraction leaves this much before the soft deadline for search and assessment. */
  readonly extractionReserveMs: number;
  /** Below this extraction time the CPU fallback runs at once. */
  readonly extractionMinMs: number;
  /** Writing the result, refunding credits, CPU steps: all after the soft deadline. */
  readonly reservesMs: { readonly write: number; readonly refund: number; readonly cpu: number };
  /** softDeadlineMs + all reserves: the latest instant the function may still be working. */
  readonly hardBoundaryMs: number;
}

const RESERVES = Object.freeze({ write: 2_500, refund: 2_500, cpu: 500 });
const RESERVE_TOTAL = RESERVES.write + RESERVES.refund + RESERVES.cpu;

/** Vercel's own margin: the hard boundary stays at least this far below maxDuration. */
export const PLATFORM_MARGIN_MS = 9_000;

const SHORT: TimingProfile = Object.freeze({
  name: "short",
  maxDurationSeconds: 60,
  clientAbortMs: 65_000,
  softDeadlineMs: 45_000,
  minStartMs: 8_000,
  allowedProfiles: Object.freeze(["lite"] as const),
  rounds: Object.freeze(["R1"] as const),
  flagRoundsMinRemainingMs: null,
  structuralRetryMinRemainingMs: null,
  timeoutsMs: Object.freeze({ extraction: 10_000, r1: 8_000, r2: null, extract: 10_000, assess: 12_000, retry: null }),
  tavilyExtractTimeoutSeconds: 8,
  extractionReserveMs: 20_000,
  extractionMinMs: 4_000,
  reservesMs: RESERVES,
  hardBoundaryMs: 45_000 + RESERVE_TOTAL,
});

const STANDARD: TimingProfile = Object.freeze({
  name: "standard",
  maxDurationSeconds: 120,
  clientAbortMs: 125_000,
  softDeadlineMs: 100_000,
  minStartMs: 20_000,
  allowedProfiles: Object.freeze(["lite", "full"] as const),
  rounds: Object.freeze(["R1", "R2"] as const),
  flagRoundsMinRemainingMs: 35_000,
  structuralRetryMinRemainingMs: 25_000,
  timeoutsMs: Object.freeze({ extraction: 12_000, r1: 8_000, r2: 8_000, extract: 12_000, assess: 15_000, retry: 12_000 }),
  tavilyExtractTimeoutSeconds: 10,
  extractionReserveMs: 60_000,
  extractionMinMs: 4_000,
  reservesMs: RESERVES,
  hardBoundaryMs: 100_000 + RESERVE_TOTAL,
});

/** 60 -> short, 120 -> standard; any other value throws. */
export function timingFor(maxDuration: number): TimingProfile {
  if (maxDuration === 60) return SHORT;
  if (maxDuration === 120) return STANDARD;
  throw new RangeError(`No v5 timing profile for maxDuration=${String(maxDuration)}; use 60 or 120.`);
}

export interface Deadlines {
  readonly t0: number;
  readonly softDeadlineAt: number;
  readonly hardBoundaryAt: number;
  /** t0 + maxDuration: the accepted.deadlineAt the client polls against. */
  readonly deadlineAt: number;
}

export function deadlinesFor(profile: TimingProfile, t0: number): Deadlines {
  return Object.freeze({
    t0,
    softDeadlineAt: t0 + profile.softDeadlineMs,
    hardBoundaryAt: t0 + profile.hardBoundaryMs,
    deadlineAt: t0 + profile.maxDurationSeconds * 1_000,
  });
}

/** The verification profile actually used: short downgrades full to lite (the caller logs the downgrade). */
export function effectiveVerifyProfile(
  profile: TimingProfile,
  requested: TimedVerifyProfile,
): { readonly profile: TimedVerifyProfile; readonly downgraded: boolean } {
  if (profile.allowedProfiles.includes(requested)) return { profile: requested, downgraded: false };
  return { profile: "lite", downgraded: true };
}

/**
 * Timeout for one provider call: min(own timeout, time left before the soft deadline), or null when the
 * call must not start because less than minStartMs remains.
 */
export function providerTimeoutMs(
  profile: TimingProfile,
  ownTimeoutMs: number,
  now: number,
  softDeadlineAt: number,
): number | null {
  const remaining = softDeadlineAt - now;
  if (remaining < profile.minStartMs) return null;
  return Math.min(ownTimeoutMs, remaining);
}

/**
 * Extraction timeout: min(cap, softDeadlineAt - now - reserve) with cap/reserve 10 s/20 s (short) or
 * 12 s/60 s (standard). Null means "run the CPU fallback now" (less than 4 s would be left).
 */
export function extractionTimeoutMs(profile: TimingProfile, now: number, softDeadlineAt: number): number | null {
  const available = Math.min(profile.timeoutsMs.extraction, softDeadlineAt - now - profile.extractionReserveMs);
  return available < profile.extractionMinMs ? null : available;
}

/** Flag rounds start only in a profile that has them and with enough time left. */
export function canStartFlagRound(profile: TimingProfile, now: number, softDeadlineAt: number): boolean {
  return profile.flagRoundsMinRemainingMs !== null && softDeadlineAt - now >= profile.flagRoundsMinRemainingMs;
}

/** The structural retry of the assessment runs only in a profile that allows it and with enough time left. */
export function canRetryAssessment(profile: TimingProfile, now: number, softDeadlineAt: number): boolean {
  return (
    profile.structuralRetryMinRemainingMs !== null && softDeadlineAt - now >= profile.structuralRetryMinRemainingMs
  );
}
