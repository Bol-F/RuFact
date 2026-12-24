import type { Redis } from "@upstash/redis";
import { HISTORY_RETENTION_SECONDS } from "../domain/history-payload.ts";
import type { HistoryOwner, HistoryStore, SaveResult } from "../application/history-service.ts";
import { AGREED, AGREED_WITHOUT_HISTORY, accountRowsKey } from "../application/account-row.ts";
import { ACCOUNT_MS } from "#src/modules/activity/domain/activity.ts";

/** The database is a free plan shared with the rate limiter and payments, so history must stay bounded. */
export const MAX_HISTORY_USERS = 200;

// The account's row says whether texts are saved. Switching it off deletes them in the same step, so that no save can come in
// between. Answers 0 when the account did not agree to the current policy: then it only deletes.
export const HISTORY_SWITCH_SCRIPT = `-- rufact-history-switch-v1
local account, version, wanted, user, lives = unpack(ARGV)
if wanted ~= version then
  redis.call('DEL', KEYS[2])
  redis.call('ZREM', KEYS[3], user)
end
local state, rest = string.match(redis.call('HGET', KEYS[1], account) or '', '^([^|]*)(|.*)$')
if state ~= version and state ~= version .. '-' then return 0 end
if redis.pcall('HSETEX', KEYS[1], 'PX', lives, 'FIELDS', 1, account, wanted .. rest) ~= 1 then return -1 end
return 1
`;

// One atomic script, so a save can never bring back what was just deleted or switched off. It asks the account's row, never the
// browser. Every item gets its own end, also those saved before items had one: otherwise the items of somebody who stops
// saving would stay until the whole history expires. A chat is read, continued and written back, so its save counts only while
// the stored one is still the one that was read.
// Answers: 1 saved, 2 saved without an end of its own, 0 switched off, -1 the account did not agree, -2 no room for one more
// person, -3 the chat has changed or was deleted meanwhile.
export const HISTORY_SAVE_SCRIPT = `-- rufact-history-save-v3
local field, value, before, account, version, user = ARGV[1], ARGV[2], ARGV[3], ARGV[4], ARGV[5], ARGV[6]
local max, now, ttl, room = tonumber(ARGV[7]), tonumber(ARGV[8]), tonumber(ARGV[9]), tonumber(ARGV[10])
local state = string.match(redis.call('HGET', KEYS[3], account) or '', '^([^|]*)|')
if state ~= version then return state == version .. '-' and 0 or -1 end
local all = redis.call('HGETALL', KEYS[1])
local kind = string.match(field, '^(%a+):')
local same, fields, ends, old = {{field, now}}, {field}, {ttl * 1000}, ''
local gone = {}
for i = 1, #all, 2 do
  local name, at = all[i], tonumber(string.match(all[i + 1], '^(%d+)|'))
  if name == field then old = string.match(all[i + 1], '^%d+') or ''
  elseif at then
    if at <= now - ttl * 1000 then table.insert(gone, name)
    else
      table.insert(fields, name)
      table.insert(ends, at + ttl * 1000 - now)
      if string.match(name, '^(%a+):') == kind then table.insert(same, {name, at}) end
    end
  end
end
if old ~= before then return -3 end
if #all == 0 then
  redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now - ttl * 1000)
  if not redis.call('ZSCORE', KEYS[2], user) and redis.call('ZCARD', KEYS[2]) >= room then return -2 end
end
redis.call('HSET', KEYS[1], field, value)
table.sort(same, function(a, b) return a[2] > b[2] end)
for i = max + 1, #same do table.insert(gone, same[i][1]) end
if #gone > 0 then redis.call('HDEL', KEYS[1], unpack(gone)) end
redis.call('EXPIRE', KEYS[1], ttl)
redis.call('ZADD', KEYS[2], now, user)
local left = redis.pcall('HPTTL', KEYS[1], 'FIELDS', #fields, unpack(fields))
if type(left) ~= 'table' or left.err then return 2 end
for i, ms in ipairs(left) do
  if tonumber(ms) == -1 then redis.call('HPEXPIRE', KEYS[1], ends[i], 'FIELDS', 1, fields[i]) end
end
return 1
`;

// Atomic, so two accounts can never receive the same picture. No expiry: it stays the same until the account is deleted. The
// account's row is asked in the same step, so an account that was deleted a moment ago does not get a new one.
export const AVATAR_SCRIPT = `-- rufact-avatar-v2
local mine = redis.call('HGET', KEYS[1], ARGV[1])
if mine then return mine end
local state = string.match(redis.call('HGET', KEYS[3], ARGV[2]) or '', '^([^|]*)|')
if state ~= ARGV[3] and state ~= ARGV[3] .. '-' then return false end
for i = 4, #ARGV do
  if redis.call('SADD', KEYS[2], ARGV[i]) == 1 then
    redis.call('HSET', KEYS[1], ARGV[1], ARGV[i])
    return ARGV[i]
  end
end
return false
`;

const SAVED: Record<number, SaveResult> = { 1: "saved", 2: "saved", 0: "off", [-1]: "agree", [-2]: "full", [-3]: "changed" };

/** `namespace` is that of the whole site: the rows of the accounts belong to the records. */
export function createRedisHistoryStore(redis: Redis, namespace: string): HistoryStore {
  const prefix = `${namespace}:history:`, rows = accountRowsKey(namespace);
  const name = (key: string) => `${prefix}${key}`;
  const users = `${prefix}users`;
  async function change({ user, account }: HistoryOwner, wanted: string) {
    const result = Number(await redis.eval(HISTORY_SWITCH_SCRIPT, [rows, name(user), users], [account, AGREED, wanted, user, ACCOUNT_MS]));
    if (result < 0) throw new Error("The database gave an account no end of its own");
    return result === 1;
  }
  return {
    async read({ user, account }) {
      const [row, raw] = await redis.pipeline().hget(rows, account).hgetall(name(user)).exec<[unknown, Record<string, unknown> | null]>();
      const state = typeof row === "string" ? row.split("|", 1)[0] : "";
      return {
        state: state === AGREED ? "on" : state === AGREED_WITHOUT_HISTORY ? "off" : "agree",
        items: Object.fromEntries(Object.entries(raw ?? {}).map(([field, value]) => [field, String(value)])),
      };
    },
    async item({ user }, field) {
      const value = await redis.hget(name(user), field);
      return value === null ? null : String(value);
    },
    async isFull({ user }, now) {
      const [place, taken] = await redis.pipeline().zscore(users, user).zcount(users, now - HISTORY_RETENTION_SECONDS * 1000 + 1, "+inf").exec<[number | null, number]>();
      return place === null && Number(taken) >= MAX_HISTORY_USERS;
    },
    switchOn: owner => change(owner, AGREED),
    async switchOff(owner) { await change(owner, AGREED_WITHOUT_HISTORY); },
    async save({ user, account }, { field, value, before, max, now }) {
      const result = Number(await redis.eval(HISTORY_SAVE_SCRIPT, [name(user), users, rows],
        [field, value, before, account, AGREED, user, max, now, HISTORY_RETENTION_SECONDS, MAX_HISTORY_USERS]));
      // The site promises 30 days for every item, so this has to be seen in the server's log.
      if (result === 2) console.error("The database gave a history item no end of its own.");
      return SAVED[result];
    },
    async remove({ user }, ...fields) { await redis.hdel(name(user), ...fields); },
    async clear({ user }) { await redis.multi().del(name(user)).zrem(users, user).exec(); },
    async forget({ user }) {
      const code = await redis.hget(`${prefix}avatars`, user);
      const everything = redis.multi().del(name(user)).zrem(users, user).hdel(`${prefix}avatars`, user);
      if (code !== null) everything.srem(`${prefix}avatars-used`, code);
      await everything.exec();
    },
    async avatar({ user, account }, candidates) {
      const code = await redis.eval(AVATAR_SCRIPT, [`${prefix}avatars`, `${prefix}avatars-used`, rows], [user, account, AGREED, ...candidates]);
      return typeof code === "string" ? code : null;
    },
  };
}
