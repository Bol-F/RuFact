import type { Redis } from "@upstash/redis";
import { HISTORY_RETENTION_SECONDS } from "../domain/history-payload.ts";
import type { HistoryStore } from "../application/history-service.ts";

const REQUESTS_PER_MINUTE = 60;
/** The database is a free plan shared with the rate limiter and payments, so history must stay bounded. */
export const MAX_HISTORY_USERS = 200;

export const HISTORY_ENABLE_SCRIPT = `-- rufact-history-enable-v1
local now, ttl = tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now - ttl * 1000)
if not redis.call('ZSCORE', KEYS[2], ARGV[1]) and redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[4]) then return 0 end
redis.call('ZADD', KEYS[2], now, ARGV[1])
redis.call('HSET', KEYS[1], 'on', '1')
redis.call('EXPIRE', KEYS[1], ttl)
return 1
`;

// One atomic script, so a save can never bring back history that was just switched off. Every item gets its own end, also
// those saved before items had one: otherwise the items of somebody who stops saving would stay until the whole history
// expires. Answers 2 when the item is saved but the database gives items no end.
export const HISTORY_SAVE_SCRIPT = `-- rufact-history-save-v2
if redis.call('HEXISTS', KEYS[1], 'on') == 0 then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
local max, now, ttl = tonumber(ARGV[3]), tonumber(ARGV[4]), tonumber(ARGV[5])
local kind = string.match(ARGV[1], '^(%a+):')
local all = redis.call('HGETALL', KEYS[1])
local same, fields, ends = {}, {}, {}
for i = 1, #all, 2 do
  local field, value = all[i], all[i + 1]
  if field ~= 'on' then
    local at = tonumber(string.match(value, '^(%d+)|')) or 0
    if at <= now - ttl * 1000 then redis.call('HDEL', KEYS[1], field)
    else
      table.insert(fields, field)
      table.insert(ends, at + ttl * 1000 - now)
      if string.match(field, '^(%a+):') == kind then table.insert(same, {field, at}) end
    end
  end
end
table.sort(same, function(a, b) return a[2] > b[2] end)
for i = max + 1, #same do redis.call('HDEL', KEYS[1], same[i][1]) end
redis.call('EXPIRE', KEYS[1], ttl)
redis.call('ZADD', KEYS[2], now, ARGV[6])
local left = redis.pcall('HPTTL', KEYS[1], 'FIELDS', #fields, unpack(fields))
if type(left) ~= 'table' or left.err then return 2 end
for i, ms in ipairs(left) do
  if ms == -1 then redis.call('HPEXPIRE', KEYS[1], ends[i], 'FIELDS', 1, fields[i]) end
end
return 1
`;

// Atomic, so two accounts can never receive the same picture. No expiry: it stays the same until the account is deleted.
export const AVATAR_SCRIPT = `-- rufact-avatar-v1
local mine = redis.call('HGET', KEYS[1], ARGV[1])
if mine then return mine end
for i = 2, #ARGV do
  if redis.call('SADD', KEYS[2], ARGV[i]) == 1 then
    redis.call('HSET', KEYS[1], ARGV[1], ARGV[i])
    return ARGV[i]
  end
end
return false
`;

export const HISTORY_RATE_SCRIPT = `-- rufact-history-rate-v1
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
return count
`;

export function createRedisHistoryStore(redis: Redis, prefix: string): HistoryStore {
  const name = (key: string) => `${prefix}${key}`;
  const users = `${prefix}users`;
  return {
    async read(key) {
      const raw = await redis.hgetall<Record<string, unknown>>(name(key));
      return Object.fromEntries(Object.entries(raw ?? {}).map(([field, value]) => [field, String(value)]));
    },
    async enable(key, now) {
      return Number(await redis.eval(HISTORY_ENABLE_SCRIPT, [name(key), users], [key, now, HISTORY_RETENTION_SECONDS, MAX_HISTORY_USERS])) === 1;
    },
    async save(key, field, value, max, now) {
      const result = Number(await redis.eval(HISTORY_SAVE_SCRIPT, [name(key), users], [field, value, max, now, HISTORY_RETENTION_SECONDS, key]));
      // The site promises 30 days for every item, so this has to be seen in the server's log.
      if (result === 2) console.error("The database gave a history item no end of its own.");
      return result > 0;
    },
    async remove(key, ...fields) { await redis.hdel(name(key), ...fields); },
    async disable(key) {
      await redis.del(name(key));
      await redis.zrem(users, key);
    },
    async isOn(key) { return Number(await redis.hexists(name(key), "on")) === 1; },
    async forget(key) {
      const code = await redis.hget(`${prefix}avatars`, key);
      const everything = redis.multi().del(name(key)).zrem(users, key).hdel(`${prefix}avatars`, key);
      if (code !== null) everything.srem(`${prefix}avatars-used`, code);
      await everything.exec();
    },
    async avatar(key, candidates) {
      const code = await redis.eval(AVATAR_SCRIPT, [`${prefix}avatars`, `${prefix}avatars-used`], [key, ...candidates]);
      return typeof code === "string" ? code : null;
    },
    async allow(key) {
      return Number(await redis.eval(HISTORY_RATE_SCRIPT, [`${prefix}rate:${key}`], [])) <= REQUESTS_PER_MINUTE;
    },
  };
}
