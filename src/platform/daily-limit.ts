import type { Redis } from "@upstash/redis";

/** Longer than the day itself, because the clocks of two servers may differ. */
const COUNTER_SECONDS = 2 * 24 * 60 * 60;

/** One request that this server lets through to the database. */
export interface DayTurn {
  /** Counts it in the database, which all servers share. False: the day is used up after all. */
  count(redis: Redis): Promise<boolean>;
  /** The request came from nobody who may use up this day, so it does not count here either. */
  giveBack(): void;
}

/**
 * How many requests one account may make in a UTC day at an address that reads the database for it. The database is a
 * free plan with 500,000 commands a month for the whole site, so a limit per minute is no protection: it starts again
 * 1,440 times a day.
 *
 * The count is in the database, because the site runs on several servers. Each server also remembers how often it has
 * asked for whom. An account that has used up its day therefore costs a server nothing more until midnight, and even
 * requests that arrive all at once can never make one server ask more often than the limit. A question that got no
 * answer counts there too: the database may have run the command and only answered too late.
 *
 * Take a turn before asking the database anything: null means that the day is used up. `key` must name the account only by
 * a keyed hash. Trouble with the database is an error in `count`, and the caller decides.
 */
export function createDailyLimit(limit: number) {
  let today = "";
  let asked = new Map<string, number>();
  return (key: string): DayTurn | null => {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== today) { today = day; asked = new Map(); }
    // An answer that arrives after midnight must not count for the new day.
    const memory = asked;
    const before = memory.get(key) ?? 0;
    if (before >= limit) return null;
    memory.set(key, before + 1);
    return {
      async count(redis) {
        const name = `${key}:${day}`;
        const count = await redis.incr(name);
        // Not a script: Upstash bills those extra. A counter that misses its end is one small key that blocks nobody tomorrow.
        if (count === 1) await redis.expire(name, COUNTER_SECONDS).catch(() => undefined);
        if (count > limit) memory.set(key, limit);
        return count <= limit;
      },
      giveBack() { memory.set(key, Math.max(0, (memory.get(key) ?? 0) - 1)); },
    };
  };
}
