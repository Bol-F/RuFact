import type { Redis } from "@upstash/redis";
import { HISTORY_RETENTION_SECONDS } from "../domain/history-payload.ts";
import type { HistoryRequest, HistoryStore } from "../application/history-service.ts";
import { createDailyLimit } from "#src/platform/daily-limit.ts";

/**
 * Far above what a person does. The highest plan has 150 checks a day and each one is saved once; deleting all 25 kept
 * items one by one also loads the list 25 times. One read can carry about 1 MB, and the free plan ends at 10 GB a month.
 */
export const HISTORY_REQUESTS_PER_DAY = { read: 100, save: 300, delete: 100 } as const satisfies Record<HistoryRequest, number>;
// Outside the store, which is made anew for every request: this is the server's memory.
const underLimit = {
  read: createDailyLimit(HISTORY_REQUESTS_PER_DAY.read),
  save: createDailyLimit(HISTORY_REQUESTS_PER_DAY.save),
  delete: createDailyLimit(HISTORY_REQUESTS_PER_DAY.delete),
};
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

// One atomic script, so a save can never bring back history that was just switched off.
export const HISTORY_SAVE_SCRIPT = `-- rufact-history-save-v1
if redis.call('HEXISTS', KEYS[1], 'on') == 0 then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
local max, now, ttl = tonumber(ARGV[3]), tonumber(ARGV[4]), tonumber(ARGV[5])
local kind = string.match(ARGV[1], '^(%a+):')
local all = redis.call('HGETALL', KEYS[1])
local same = {}
for i = 1, #all, 2 do
  local field, value = all[i], all[i + 1]
  if field ~= 'on' then
    local at = tonumber(string.match(value, '^(%d+)|')) or 0
    if at <= now - ttl * 1000 then redis.call('HDEL', KEYS[1], field)
    elseif string.match(field, '^(%a+):') == kind then table.insert(same, {field, at}) end
  end
end
table.sort(same, function(a, b) return a[2] > b[2] end)
for i = max + 1, #same do redis.call('HDEL', KEYS[1], same[i][1]) end
redis.call('EXPIRE', KEYS[1], ttl)
redis.call('ZADD', KEYS[2], now, ARGV[6])
return 1
`;

// Atomic, so two accounts can never receive the same picture. No expiry: it must stay the same for good.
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
      return Number(await redis.eval(HISTORY_SAVE_SCRIPT, [name(key), users], [field, value, max, now, HISTORY_RETENTION_SECONDS, key])) === 1;
    },
    async remove(key, field) { await redis.hdel(name(key), field); },
    async disable(key) {
      await redis.del(name(key));
      await redis.zrem(users, key);
    },
    async avatar(key, candidates) {
      const code = await redis.eval(AVATAR_SCRIPT, [`${prefix}avatars`, `${prefix}avatars-used`], [key, ...candidates]);
      return typeof code === "string" ? code : null;
    },
    allow: async (key, kind) => await underLimit[kind](`${prefix}rate:${kind}:${key}`)?.count(redis) ?? false,
  };
}
