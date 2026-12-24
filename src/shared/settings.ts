// How a setting of the host is read. Pure: the caller passes the environment. One that cannot be read counts as not set.
type Settings = Readonly<Record<string, string | undefined>>;

/** A number written in digits only. Anything else, and a number outside the range, means the fallback. */
export function wholeNumber(value: string | undefined, fallback: number, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}): number {
  const digits = value?.trim() ?? "";
  const parsed = /^\d+$/u.test(digits) ? Number(digits) : Number.NaN;
  return parsed >= min && parsed <= max ? parsed : fallback;
}

/** The address and the token of the database: the first pair of names that is complete. The two are never taken from different pairs. */
export function redisSettings(env: Settings): { url: string; token: string } | null {
  for (const [url, token] of [
    [env.UPSTASH_REDIS_REST_URL?.trim(), env.UPSTASH_REDIS_REST_TOKEN?.trim()],
    [env.KV_REST_API_URL?.trim(), env.KV_REST_API_TOKEN?.trim()],
  ]) if (url && token) return { url, token };
  return null;
}
