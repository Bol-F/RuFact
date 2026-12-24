import type { Redis } from "@upstash/redis";
import { endedWithAll, type EndedAll, type EndedSessionStore } from "../application/ended-sessions.ts";
import { SESSION_MAX_AGE_SECONDS } from "../domain/session-ticket.ts";

// Checking the kept sign-in in the same step matters: otherwise somebody who was signed out a moment ago could end all others.
export const SESSIONS_END_ALL_SCRIPT = `-- rufact-sessions-end-all-v1
local at, kept = string.match(redis.call('GET', KEYS[1]) or '', '^(%d+)|(.*)$')
local before = tonumber(at or '0')
if ARGV[2] ~= '' then
  if redis.call('EXISTS', KEYS[2]) == 1 then return 0 end
  if tonumber(ARGV[3]) <= before and kept ~= ARGV[2] then return 0 end
end
if tonumber(ARGV[1]) > before then at = ARGV[1] end
redis.call('SET', KEYS[1], at .. '|' .. ARGV[2], 'EX', ARGV[4])
return 1`;

function parseAll(value: unknown): EndedAll | null {
  const match = typeof value === "string" ? /^(\d+)\|(.*)$/u.exec(value) : null;
  return match ? { at: Number(match[1]), kept: match[2] || null } : null;
}

/** Endings stay as long as a cookie can live. */
export function createRedisEndedSessionStore(redis: Redis, namespace: string): EndedSessionStore {
  const one = (session: string) => `${namespace}:ended:${session}`;
  const every = (account: string) => `${namespace}:ended-all:${account}`;
  return {
    async state(sessions, account) {
      const [all, ...found] = await redis.mget<unknown[]>(every(account), ...sessions.map(one));
      return { ended: sessions.filter((_, index) => found[index] !== null), all: parseAll(all) };
    },
    async end(session) { return await redis.set(one(session), 1, { ex: SESSION_MAX_AGE_SECONDS, nx: true }) === "OK"; },
    async endAll(account, now, kept) {
      const keys = kept ? [every(account), one(kept.session)] : [every(account)];
      const argv = [now, kept?.session ?? "", kept?.started ?? 0, SESSION_MAX_AGE_SECONDS];
      return Number(await redis.eval(SESSIONS_END_ALL_SCRIPT, keys, argv)) === 1;
    },
  };
}

/** For development and the browser tests, which run without a database. Never used in production. */
export function createMemoryEndedSessionStore(): EndedSessionStore {
  const ended = new Set<string>();
  const accounts = new Map<string, EndedAll>();
  return {
    async state(sessions, account) { return { ended: sessions.filter(session => ended.has(session)), all: accounts.get(account) ?? null }; },
    async end(session) { return !ended.has(session) && Boolean(ended.add(session)); },
    async endAll(account, now, kept) {
      const before = accounts.get(account) ?? null;
      if (kept && (ended.has(kept.session) || endedWithAll(before, kept.session, kept.started))) return false;
      accounts.set(account, { at: Math.max(now, before?.at ?? 0), kept: kept?.session ?? null });
      return true;
    },
  };
}
