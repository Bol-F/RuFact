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
  /** How many turns this server has counted, or how many the database has counted, whichever is more. */
  used: number;
  /** The last question to the database. It may still be waiting for its answer. */
  last?: Promise<number>;
  /** Everybody who came while that question was on its way. */
  waiting?: Group;
}

/** Turns that one question counts together. `total` is what the database has counted with them. */
interface Group {
  size: number;
  total: Promise<number>;
}

/**
 * How many requests one account or address may make in a UTC day where each request costs the database something. The
 * database is a free plan with 500,000 commands a month for the whole site, so a limit per minute is no protection: it
 * starts again 1,440 times a day.
 *
 * The count is in the database, because the site runs on several servers. Each server also remembers what it knows about
 * whom. Whoever has used up the day therefore costs a server nothing more until midnight. A question that got no answer
 * counts there too: the database may have run the command and only answered too late.
 *
 * A server has one question about a key on its way at a time. Whoever comes meanwhile waits, shares its failure, and is
 * then counted together with the others by one command. Otherwise a burst would ask up to the whole limit on every server.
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

    async function ask(redis: Redis, group: Group) {
      try { await memory.last; } finally { memory.waiting = undefined; memory.open -= group.size; }
      if (memory.used >= limit) return Infinity;
      memory.used += group.size;
      const name = `${key}:${day}`;
      const total = await (group.size === 1 ? redis.incr(name) : redis.incrby(name, group.size));
      // Not a script: Upstash bills those extra. A counter that misses its end is one small key that blocks nobody tomorrow.
      if (total === group.size) await redis.expire(name, COUNTER_SECONDS).catch(() => undefined);
      memory.used = Math.max(memory.used, total);
      return total;
    }
    function newGroup(redis: Redis) {
      const group: Group = { size: 0, total: Promise.resolve(0) };
      const total = group.total = memory.last = ask(redis, group);
      total.catch(() => { if (memory.last === total) memory.last = undefined; });
      return group;
    }
    return {
      async count(redis) {
        const group = memory.waiting ??= newGroup(redis);
        const place = group.size += 1;
        return await group.total - group.size + place <= limit;
      },
      giveBack() { memory.open -= 1; },
    };
  };
}
