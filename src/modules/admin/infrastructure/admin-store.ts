import type { Redis } from "@upstash/redis";
import type { AdminSessionStore } from "../application/admin-session.ts";
import { ADMIN_LOG_MAX, ADMIN_LOG_SECONDS, parseAdminLogEntry, type AdminLogEntry } from "../domain/admin-log.ts";

const REQUESTS_PER_MINUTE = 120;

export interface AdminStore extends AdminSessionStore {
  /** Counts a request and reports whether the admin is still under the limit for this minute. */
  allow(admin: number): Promise<boolean>;
  writeLog(entry: AdminLogEntry): Promise<void>;
  latestLog(count: number): Promise<AdminLogEntry[]>;
}

export function createRedisAdminStore(redis: Redis, namespace: string): AdminStore {
  const prefix = `${namespace}:admin:`, log = `${prefix}log`;
  return {
    claimLogin: async (login, seconds) => await redis.set(`${prefix}login:${login}`, 1, { nx: true, ex: seconds }) === "OK",
    async open(session, admin, seconds) { await redis.set(`${prefix}session:${session}`, admin, { ex: seconds }); },
    async adminOf(session) {
      const admin = Number(await redis.get(`${prefix}session:${session}`));
      return Number.isSafeInteger(admin) && admin > 0 ? admin : null;
    },
    async close(session) { await redis.del(`${prefix}session:${session}`); },
    async allow(admin) {
      const name = `${prefix}rate:${admin}`;
      const [count] = await redis.multi().incr(name).expire(name, 60, "NX").exec<[number, number]>();
      return count <= REQUESTS_PER_MINUTE;
    },
    async writeLog(entry) {
      await redis.multi()
        .zadd(log, { score: entry.at, member: JSON.stringify(entry) })
        .zremrangebyscore(log, 0, entry.at - ADMIN_LOG_SECONDS * 1000)
        .zremrangebyrank(log, 0, -ADMIN_LOG_MAX - 1)
        .expire(log, ADMIN_LOG_SECONDS)
        .exec();
    },
    async latestLog(count) {
      const entries = await redis.zrange<unknown[]>(log, 0, count - 1, { rev: true });
      return entries.flatMap(entry => parseAdminLogEntry(entry) ?? []);
    },
  };
}

/** For development and the browser tests, which run without a database. Never used in production. */
export function createMemoryAdminStore(now: () => number = Date.now): AdminStore {
  const values = new Map<string, { value: number; until: number }>();
  const log: AdminLogEntry[] = [];
  const live = (name: string) => {
    const found = values.get(name);
    return found && found.until > now() ? found.value : null;
  };
  const put = (name: string, value: number, seconds: number) => { values.set(name, { value, until: now() + seconds * 1000 }); };
  return {
    async claimLogin(login, seconds) {
      if (live(`login:${login}`) !== null) return false;
      put(`login:${login}`, 1, seconds);
      return true;
    },
    async open(session, admin, seconds) { put(`session:${session}`, admin, seconds); },
    async adminOf(session) { return live(`session:${session}`); },
    async close(session) { values.delete(`session:${session}`); },
    async allow() { return true; },
    async writeLog(entry) { log.unshift(entry); log.length = Math.min(log.length, ADMIN_LOG_MAX); },
    async latestLog(count) { return log.slice(0, count); },
  };
}
