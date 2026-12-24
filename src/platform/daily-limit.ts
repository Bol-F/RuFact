import type { Redis } from "@upstash/redis";

/** Longer than the day itself, because the clocks of two servers may differ. */
const COUNTER_SECONDS = 2 * 24 * 60 * 60;

/** One request that this server lets through to the database. */
export interface DayTurn {
  /** Counts it in the database, which all servers share. False: the day is used up after all. */
  count(redis: Redis): Promise<boolean>;
  /** It turned out not to belong to this day's count, so this server forgets it. */
  giveBack(): void;
}

/** What this server knows about one key today. */
interface Memory {
  /** Turns that were taken and neither counted nor given back. */
  open: number;
  /** How often this server has asked the database, or what the database has counted, whichever is more. */
  used: number;
  /** The first question that the database has answered, or that is still waiting for its answer. */
  first?: Promise<boolean>;
}

/**
 * How many requests one account or address may make in a UTC day where each request costs the database something. The
 * database is a free plan with 500,000 commands a month for the whole site, so a limit per minute is no protection: it
 * starts again 1,440 times a day.
 *
 * The count is in the database, because the site runs on several servers. Each server also remembers how often it has
 * asked for whom. Whoever has used up the day therefore costs a server nothing more until midnight, and even requests
 * that arrive all at once can never make one server ask more often than the limit. A question that got no answer counts
 * there too: the database may have run the command and only answered too late.
 *
 * A server that has not heard about somebody today asks once, and the other requests wait for that answer and share its
 * failure. Otherwise a burst would ask up to the whole limit again on every new server, although the day is used up.
 *
 * Take a turn before asking the database anything: null means that the day is used up. `key` must name the account or the
 * address only by a keyed hash. Trouble with the database is an error in `count`, and the caller decides.
 */
export function createDailyLimit(limit: number) {
  let today = "";
  let known = new Map<string, Memory>();
  return (key: string): DayTurn | null => {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== today) { today = day; known = new Map(); }
    // An answer that arrives after midnight must not count for the new day, so a turn keeps the memory it was taken from.
    const memory = known.get(key) ?? { open: 0, used: 0 };
    if (memory.open + memory.used >= limit) return null;
    memory.open += 1;
    known.set(key, memory);

    async function ask(redis: Redis) {
      const name = `${key}:${day}`;
      const count = await redis.incr(name);
      // Not a script: Upstash bills those extra. A counter that misses its end is one small key that blocks nobody tomorrow.
      if (count === 1) await redis.expire(name, COUNTER_SECONDS).catch(() => undefined);
      memory.used = Math.max(memory.used, count);
      return count <= limit;
    }
    return {
      async count(redis) {
        const { first } = memory;
        try { if (first) await first; } finally { memory.open -= 1; }
        if (memory.used >= limit) return false;
        memory.used += 1;
        const answer = ask(redis);
        if (!first) {
          memory.first = answer;
          answer.catch(() => { memory.first = undefined; });
        }
        return answer;
      },
      giveBack() { memory.open -= 1; },
    };
  };
}
