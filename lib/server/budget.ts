// What one check may cost. Every search of the site, the bot and the API takes its credit here before it is sent.
export type CreditDecision = "ok" | "used-up" | "unavailable";

/**
 * "fast": answered by the calculator or an official table. "standard": one search. "deep": one more search in another
 * language when the first one settled nothing. A check cannot pass its own ceiling, whatever its caller does.
 */
export const PROFILE_CREDITS = { fast: 0, standard: 1, deep: 2 } as const;
export type CheckProfile = keyof typeof PROFILE_CREDITS;

export interface CreditSources {
  /** For the first search. The caller's own limits have already counted it against the visitor and the day. */
  first: () => Promise<CreditDecision>;
  /** For a further search, which nobody has counted yet: it has to take from the day as well. */
  further: () => Promise<CreditDecision>;
}

export function checkLedger(profile: CheckProfile, { first, further }: CreditSources) {
  let taken = 0;
  return {
    /** Ask before a search. Anything but "ok" means: do not search. A credit is never given back. */
    async reserve(): Promise<CreditDecision> {
      if (taken >= PROFILE_CREDITS[profile]) return "used-up";
      const source = taken === 0 ? first : further;
      // Counted before the wait, so two searches that ask at once cannot both take the last credit.
      taken += 1;
      return source().catch(() => "unavailable" as const);
    },
  };
}

/** Redis runs this as one step: all ceilings are read before any counter moves, so parallel checks cannot pass one. */
export const RESERVE_CREDITS = `
for i, key in ipairs(KEYS) do
  local count = tonumber(redis.call('GET', key) or '0')
  if count >= tonumber(ARGV[2*i-1]) then return 0 end
end
for i, key in ipairs(KEYS) do
  if redis.call('INCR', key) == 1 then redis.call('EXPIRE', key, ARGV[2*i]) end
end
return 1`;
