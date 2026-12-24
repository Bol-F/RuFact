import type { Redis } from "@upstash/redis";
import type { AdminSessionStore } from "../application/admin-session.ts";
import { isTelegramUserId } from "#src/shared/telegram-identity.ts";
import { isAccountKey, type AccountOpening } from "../domain/accounts.ts";
import { ADMIN_LOG_MAX, ADMIN_LOG_SECONDS, OPENINGS_MAX, parseAdminLogEntry, type AdminLogEntry } from "../domain/admin-log.ts";

const REQUESTS_PER_MINUTE = 120;

export interface AdminStore extends AdminSessionStore {
  /** Counts a request and reports whether the admin is still under the limit for this minute. */
  allow(admin: number): Promise<boolean>;
  writeLog(entry: AdminLogEntry): Promise<void>;
  latestLog(count: number): Promise<AdminLogEntry[]>;
  /** One entry for each admin, account and day, however often the page is opened. */
  writeOpening(opening: AccountOpening, now: number): Promise<void>;
  latestOpenings(count: number): Promise<AccountOpening[]>;
}

const openingText = ({ day, admin, account }: AccountOpening) => `${day}|${admin}|${account}`;

function parseOpening(value: unknown): AccountOpening | null {
  const [day, id, account] = typeof value === "string" ? value.split("|") : [];
  const admin = Number(id);
  return /^\d{4}-\d\d-\d\d$/u.test(day ?? "") && isTelegramUserId(admin) && isAccountKey(account) ? { day, admin, account } : null;
}

export function createRedisAdminStore(redis: Redis, namespace: string): AdminStore {
  const prefix = `${namespace}:admin:`, log = `${prefix}log`, openings = `${prefix}openings`;
  async function append(list: string, at: number, member: string, most: number) {
    await redis.multi()
      .zadd(list, { score: at, member })
      .zremrangebyscore(list, 0, at - ADMIN_LOG_SECONDS * 1000)
      .zremrangebyrank(list, 0, -most - 1)
      .expire(list, ADMIN_LOG_SECONDS)
      .exec();
  }
  return {
    claimLogin: async (login, seconds) => await redis.set(`${prefix}login:${login}`, 1, { nx: true, ex: seconds }) === "OK",
    async open(admin, session, seconds) { await redis.set(`${prefix}session:${admin}`, session, { ex: seconds }); },
    async sessionOf(admin) {
      const session = await redis.get(`${prefix}session:${admin}`);
      return typeof session === "string" ? session : null;
    },
    async close(admin) { await redis.del(`${prefix}session:${admin}`); },
    async allow(admin) {
      const name = `${prefix}rate:${admin}`;
      const [count] = await redis.multi().incr(name).expire(name, 60, "NX").exec<[number, number]>();
      return count <= REQUESTS_PER_MINUTE;
    },
    writeLog: entry => append(log, entry.at, JSON.stringify(entry), ADMIN_LOG_MAX),
    async latestLog(count) {
      const entries = await redis.zrange<unknown[]>(log, 0, count - 1, { rev: true });
      return entries.flatMap(entry => parseAdminLogEntry(entry) ?? []);
    },
    writeOpening: (opening, now) => append(openings, now, openingText(opening), OPENINGS_MAX),
    async latestOpenings(count) {
      return (await redis.zrange<unknown[]>(openings, 0, count - 1, { rev: true })).flatMap(entry => parseOpening(entry) ?? []);
    },
  };
}

/** For development and the browser tests, which run without a database. Never used in production. */
export function createMemoryAdminStore(now: () => number = Date.now): AdminStore {
  const values = new Map<string, { value: string; until: number }>();
  const log: AdminLogEntry[] = [];
  let openings: AccountOpening[] = [];
  const live = (name: string) => {
    const found = values.get(name);
    return found && found.until > now() ? found.value : null;
  };
  const put = (name: string, value: string, seconds: number) => { values.set(name, { value, until: now() + seconds * 1000 }); };
  return {
    async claimLogin(login, seconds) {
      if (live(`login:${login}`) !== null) return false;
      put(`login:${login}`, "used", seconds);
      return true;
    },
    async open(admin, session, seconds) { put(`session:${admin}`, session, seconds); },
    async sessionOf(admin) { return live(`session:${admin}`); },
    async close(admin) { values.delete(`session:${admin}`); },
    async allow() { return true; },
    async writeLog(entry) { log.unshift(entry); log.length = Math.min(log.length, ADMIN_LOG_MAX); },
    async latestLog(count) { return log.slice(0, count); },
    async writeOpening(opening) { openings = [opening, ...openings.filter(other => openingText(other) !== openingText(opening))].slice(0, OPENINGS_MAX); },
    async latestOpenings(count) { return openings.slice(0, count); },
  };
}
