// Switches of the v2 API. Pure: the caller passes the environment. A value that cannot be read means the default.
export type VerifyEnv = Readonly<Record<string, string | undefined>>;

export interface IntegerRange { readonly min: number; readonly max: number }

export const RESULT_TTL_SECONDS: IntegerRange = Object.freeze({ min: 60, max: 86_400 });

export interface VerifyFlags {
  /** VERIFY_V5_ENABLED: answers /api/v2/check. Off by default, and never on in production. */
  readonly apiEnabled: boolean;
  /** RUFACT_ENV or VERCEL_ENV is "production". */
  readonly production: boolean;
  /** How long a result can be fetched again with its private token. */
  readonly resultTtlSeconds: number;
}

const isBlank = (value: string | undefined): value is undefined => value === undefined || value.trim() === "";

export function readBooleanFlag(value: string | undefined, fallback = false): boolean {
  return isBlank(value) ? fallback : value.trim().toLowerCase() === "true";
}

/** A plain decimal integer inside [min, max]; otherwise the fallback. */
export function readIntegerFlag(value: string | undefined, range: IntegerRange, fallback: number): number {
  if (isBlank(value) || !/^\d{1,9}$/u.test(value.trim())) return fallback;
  const parsed = Number(value.trim());
  return parsed >= range.min && parsed <= range.max ? parsed : fallback;
}

export function isProductionEnv(env: VerifyEnv): boolean {
  return [env.RUFACT_ENV, env.VERCEL_ENV].some((value) => value?.trim().toLowerCase() === "production");
}

export function readVerifyFlags(env: VerifyEnv): VerifyFlags {
  return Object.freeze({
    apiEnabled: readBooleanFlag(env.VERIFY_V5_ENABLED),
    production: isProductionEnv(env),
    resultTtlSeconds: readIntegerFlag(env.VERIFY_RESULT_TTL_SECONDS, RESULT_TTL_SECONDS, 3_600),
  });
}
