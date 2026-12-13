// Server flags of the v5 pipeline (ALGORITHM.md §26): parsing only, no side effects.
//
// - A boolean is on only when value.trim().toLowerCase() === "true" (as GEMINI_REVIEW_ENABLED). An empty
//   or whitespace-only value counts as unset, which matters only for the default-on VERIFY_EXTRACT_ENABLED.
// - A number must be a plain decimal integer inside its range; anything else gives the default.
// - An enum value outside its list gives the default.
// - Every flag that changes production cost defaults to off or to today's value (decision D4).
// - VERIFY_REGISTRY_ALLOW_UNREVIEWED is ignored when RUFACT_ENV or VERCEL_ENV is "production".
// - The statistical signal stays hidden by default (decision D1); STATISTICAL_SIGNAL_PUBLIC has an effect
//   only together with STATISTICAL_SIGNAL_ENABLED.
//
// The caller passes the environment (process.env on the server, a plain object in tests).

export type VerifyEnv = Readonly<Record<string, string | undefined>>;

export type VerifyProfile = "lite" | "full";
export type UzVetoesMode = "shadow" | "enforce-base" | "enforce";
export type LanguageVetoMode = "shadow" | "enforce";
export type ResultCacheMode = "off" | "per-user";

export interface ProfileBudget {
  readonly maxClaims: number;
  readonly maxCreditsPerCheck: number;
}

/** lite: 3 claims / 5 credits; full: 4 claims / 6 credits (§20.4). */
export const PROFILE_BUDGETS: Readonly<Record<VerifyProfile, ProfileBudget>> = Object.freeze({
  lite: Object.freeze({ maxClaims: 3, maxCreditsPerCheck: 5 }),
  full: Object.freeze({ maxClaims: 4, maxCreditsPerCheck: 6 }),
});

interface IntegerRange {
  readonly min: number;
  readonly max: number;
}

export const FLAG_RANGES = Object.freeze({
  VERIFY_MAX_CLAIMS: Object.freeze({ min: 1, max: 6 }),
  VERIFY_MAX_CREDITS_PER_CHECK: Object.freeze({ min: 2, max: 12 }),
  INTERNET_DAILY_MAX_CREDITS: Object.freeze({ min: 1, max: 1_000 }),
  INTERNET_MONTHLY_MAX_CREDITS: Object.freeze({ min: 1, max: 100_000 }),
  VERIFY_RESULT_TTL_SECONDS: Object.freeze({ min: 60, max: 86_400 }),
  VERIFY_RESULT_RATE_LIMIT_MAX: Object.freeze({ min: 1, max: 600 }),
  VERIFY_RESULT_RATE_LIMIT_WINDOW: Object.freeze({ min: 10, max: 3_600 }),
} satisfies Record<string, IntegerRange>);

/** Today's limiter default for INTERNET_DAILY_MAX_REQUESTS (lib/server/rate-limit.ts). */
export const DEFAULT_INTERNET_DAILY_REQUESTS = 30;

export interface VerifyFlags {
  readonly v5Enabled: boolean;
  readonly profile: VerifyProfile;
  /** null: take the profile's value (see budgetFor). */
  readonly maxClaims: number | null;
  /** null: take the profile's value (see budgetFor). */
  readonly maxCreditsPerCheck: number | null;
  readonly internetDailyMaxCredits: number;
  /** null: no monthly ceiling (the monthly counter is still written). */
  readonly internetMonthlyMaxCredits: number | null;
  readonly extractEnabled: boolean;
  readonly scriptVariantQuery: boolean;
  readonly exactOriginQuery: boolean;
  readonly crossLanguageQuery: boolean;
  readonly lexExtractEnabled: boolean;
  readonly snippetDecisive: boolean;
  readonly unknownDomainsAsSecondary: boolean;
  /** Already false in production, whatever the variable says. */
  readonly registryAllowUnreviewed: boolean;
  readonly uzVetoesMode: UzVetoesMode;
  readonly languageVetoMode: LanguageVetoMode;
  readonly resultTtlSeconds: number;
  readonly resultCacheMode: ResultCacheMode;
  readonly resultRateLimitMax: number;
  readonly resultRateLimitWindowSeconds: number;
  readonly v5Analyze: boolean;
  readonly statisticalSignalEnabled: boolean;
  /** True only when STATISTICAL_SIGNAL_ENABLED and STATISTICAL_SIGNAL_PUBLIC are both "true". */
  readonly statisticalSignalPublic: boolean;
  readonly telegramForwardOriginEnabled: boolean;
  readonly telegramVerifyV5: boolean;
  /** RUFACT_ENV or VERCEL_ENV is "production". */
  readonly production: boolean;
}

function isBlank(value: string | undefined): value is undefined {
  return value === undefined || value.trim() === "";
}

export function readBooleanFlag(value: string | undefined, fallback = false): boolean {
  if (isBlank(value)) return fallback;
  return value.trim().toLowerCase() === "true";
}

/** A plain decimal integer inside [min, max]; otherwise the fallback. */
export function readIntegerFlag(value: string | undefined, range: IntegerRange, fallback: number): number;
export function readIntegerFlag(value: string | undefined, range: IntegerRange, fallback: null): number | null;
export function readIntegerFlag(value: string | undefined, range: IntegerRange, fallback: number | null) {
  if (isBlank(value)) return fallback;
  const trimmed = value.trim();
  if (!/^\d{1,9}$/u.test(trimmed)) return fallback;
  const parsed = Number(trimmed);
  return parsed >= range.min && parsed <= range.max ? parsed : fallback;
}

export function readEnumFlag<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  if (isBlank(value)) return fallback;
  const normalized = value.trim().toLowerCase();
  return (allowed as readonly string[]).includes(normalized) ? (normalized as T) : fallback;
}

export function isProductionEnv(env: VerifyEnv): boolean {
  return [env.RUFACT_ENV, env.VERCEL_ENV].some((value) => value?.trim().toLowerCase() === "production");
}

/**
 * INTERNET_DAILY_MAX_REQUESTS exactly as lib/server/rate-limit.ts reads it (Number.parseInt, positive safe
 * integer, else 30). Kept in step by hand: lib/verify must not import lib/server.
 */
export function limiterDailyRequests(env: VerifyEnv): number {
  const parsed = Number.parseInt(env.INTERNET_DAILY_MAX_REQUESTS ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_INTERNET_DAILY_REQUESTS;
}

/**
 * INTERNET_DAILY_MAX_CREDITS: an explicit value in 1–1000, else the limiter's daily request ceiling. The
 * derived default is deliberately not clamped: with equal ceilings the credit counter can never refuse a
 * request that the internet-global limiter lets through (§20.4).
 */
export function dailyMaxCredits(env: VerifyEnv): number {
  return readIntegerFlag(env.INTERNET_DAILY_MAX_CREDITS, FLAG_RANGES.INTERNET_DAILY_MAX_CREDITS, limiterDailyRequests(env));
}

export function readVerifyFlags(env: VerifyEnv): VerifyFlags {
  const production = isProductionEnv(env);
  const statisticalSignalEnabled = readBooleanFlag(env.STATISTICAL_SIGNAL_ENABLED);
  return Object.freeze({
    v5Enabled: readBooleanFlag(env.VERIFY_V5_ENABLED),
    profile: readEnumFlag<VerifyProfile>(env.VERIFY_PROFILE, ["lite", "full"], "lite"),
    maxClaims: readIntegerFlag(env.VERIFY_MAX_CLAIMS, FLAG_RANGES.VERIFY_MAX_CLAIMS, null),
    maxCreditsPerCheck: readIntegerFlag(env.VERIFY_MAX_CREDITS_PER_CHECK, FLAG_RANGES.VERIFY_MAX_CREDITS_PER_CHECK, null),
    internetDailyMaxCredits: dailyMaxCredits(env),
    internetMonthlyMaxCredits: readIntegerFlag(
      env.INTERNET_MONTHLY_MAX_CREDITS,
      FLAG_RANGES.INTERNET_MONTHLY_MAX_CREDITS,
      null,
    ),
    extractEnabled: readBooleanFlag(env.VERIFY_EXTRACT_ENABLED, true),
    scriptVariantQuery: readBooleanFlag(env.VERIFY_SCRIPT_VARIANT_QUERY),
    exactOriginQuery: readBooleanFlag(env.VERIFY_EXACT_ORIGIN_QUERY),
    crossLanguageQuery: readBooleanFlag(env.VERIFY_CROSS_LANGUAGE_QUERY),
    lexExtractEnabled: readBooleanFlag(env.VERIFY_LEX_EXTRACT_ENABLED),
    snippetDecisive: readBooleanFlag(env.VERIFY_SNIPPET_DECISIVE),
    unknownDomainsAsSecondary: readBooleanFlag(env.VERIFY_UNKNOWN_DOMAINS_AS_SECONDARY),
    registryAllowUnreviewed: !production && readBooleanFlag(env.VERIFY_REGISTRY_ALLOW_UNREVIEWED),
    uzVetoesMode: readEnumFlag<UzVetoesMode>(env.VERIFY_UZ_VETOES_MODE, ["shadow", "enforce-base", "enforce"], "shadow"),
    languageVetoMode: readEnumFlag<LanguageVetoMode>(env.VERIFY_LANGUAGE_VETO_MODE, ["shadow", "enforce"], "shadow"),
    resultTtlSeconds: readIntegerFlag(env.VERIFY_RESULT_TTL_SECONDS, FLAG_RANGES.VERIFY_RESULT_TTL_SECONDS, 3_600),
    resultCacheMode: readEnumFlag<ResultCacheMode>(env.VERIFY_RESULT_CACHE_MODE, ["off", "per-user"], "off"),
    resultRateLimitMax: readIntegerFlag(env.VERIFY_RESULT_RATE_LIMIT_MAX, FLAG_RANGES.VERIFY_RESULT_RATE_LIMIT_MAX, 30),
    resultRateLimitWindowSeconds: readIntegerFlag(
      env.VERIFY_RESULT_RATE_LIMIT_WINDOW,
      FLAG_RANGES.VERIFY_RESULT_RATE_LIMIT_WINDOW,
      60,
    ),
    v5Analyze: readBooleanFlag(env.VERIFY_V5_ANALYZE),
    statisticalSignalEnabled,
    statisticalSignalPublic: statisticalSignalEnabled && readBooleanFlag(env.STATISTICAL_SIGNAL_PUBLIC),
    telegramForwardOriginEnabled: readBooleanFlag(env.TELEGRAM_FORWARD_ORIGIN_ENABLED),
    telegramVerifyV5: readBooleanFlag(env.TELEGRAM_VERIFY_V5),
    production,
  });
}

/** Claim and credit ceilings for the profile actually used (after a short-duration downgrade to lite). */
export function budgetFor(flags: VerifyFlags, profile: VerifyProfile = flags.profile): ProfileBudget {
  const defaults = PROFILE_BUDGETS[profile];
  return Object.freeze({
    maxClaims: flags.maxClaims ?? defaults.maxClaims,
    maxCreditsPerCheck: flags.maxCreditsPerCheck ?? defaults.maxCreditsPerCheck,
  });
}
