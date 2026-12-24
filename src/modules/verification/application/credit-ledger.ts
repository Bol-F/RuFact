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
