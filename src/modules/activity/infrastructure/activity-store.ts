import type { Redis } from "@upstash/redis";
import type { AccountRow, ActivityStore, NewEntry } from "../application/activity-service.ts";
import { ACCOUNT_MS, ENTRY_MS, MAX_ACCOUNTS, MAX_ACTIONS, MAX_SIGN_INS, MAX_VISITS, VISIT_GAP_MS } from "../domain/activity.ts";

// HSETEX writes a value together with its end. A database that does not know it writes nothing, so nothing is ever kept
// without an end. Times travel as the digits that came in, because Lua would shorten a large number.
const PUT = `local function put(key, field, value, ms)
  return redis.pcall('HSETEX', key, 'PX', ms, 'FIELDS', 1, field, value) == 1
end`;

export const ACTIVITY_AGREE_SCRIPT = `-- rufact-activity-agree-v1
${PUT}
local account, version, now, person, named, lives, most = unpack(ARGV)
local row = redis.call('HGET', KEYS[1], account)
local agreed, since = now, now
if row then
  local old, before, first, _, known = string.match(row, '^([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$')
  since = first
  if old == version then agreed = before end
  if named ~= '1' then person = known end
elseif redis.call('HLEN', KEYS[1]) >= tonumber(most) then return 0 end
if not put(KEYS[1], account, table.concat({version, agreed, since, now, person}, '|'), lives) then return -1 end
return 1`;

export const ACTIVITY_RECORD_SCRIPT = `-- rufact-activity-record-v1
${PUT}
local account, version, now, field, value, own, browser, named, lives, stays, gap, visits, actions, browsers = unpack(ARGV)
local row = redis.call('HGET', KEYS[1], account)
if not row then return 0 end
local current, agreed, since, _, person = string.match(row, '^([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$')
if current ~= version then return 0 end
local visit = string.sub(field, 1, 1) == 'v'
if visit then
  -- Only visits move this clock: the first visit after a sign-in is the one that shows a new browser.
  local seen = redis.call('HGET', KEYS[2], own)
  if seen and tonumber(now) - tonumber(string.match(seen, '^%d+')) < tonumber(gap) then return 2 end
end
if not put(KEYS[2], field, value, lives) then return -1 end
if own ~= '' then
  put(KEYS[2], own, (visit and now or '0') .. '|' .. browser, stays)
  put(KEYS[1], account, table.concat({version, agreed, since, now, named ~= '' and named or person}, '|'), stays)
end
local lists = {v = {}, a = {}, s = {}}
for _, name in ipairs(redis.call('HKEYS', KEYS[2])) do
  if name ~= own then table.insert(lists[string.sub(name, 1, 1)], name) end
end
local drop = {}
local function newest(names, most)
  table.sort(names, function(a, b) return a > b end)
  for i = tonumber(most) + 1, #names do table.insert(drop, names[i]) end
end
newest(lists.v, visits)
newest(lists.a, actions)
if own ~= '' and #lists.s >= tonumber(browsers) then
  -- Each use writes a browser anew with a full year, so the one with the least time left was used least recently.
  local left, seen = redis.call('HPTTL', KEYS[2], 'FIELDS', #lists.s, unpack(lists.s)), {}
  for i, name in ipairs(lists.s) do seen[name] = tonumber(left[i]) end
  table.sort(lists.s, function(a, b) if seen[a] ~= seen[b] then return seen[a] > seen[b] end return a > b end)
  for i = tonumber(browsers), #lists.s do table.insert(drop, lists.s[i]) end
end
if #drop > 0 then redis.call('HDEL', KEYS[2], unpack(drop)) end
return 1`;

function parseRow(value: unknown): AccountRow | null {
  const [version, agreed, since, lastVisit, ...person] = typeof value === "string" ? value.split("|") : [];
  return person.length ? { version, agreed: Number(agreed), since: Number(since), lastVisit: Number(lastVisit), person: person.join("|") } : null;
}

const NO_END = "The database gave a record no end of its own";

export function createRedisActivityStore(redis: Redis, namespace: string): ActivityStore {
  const accounts = `${namespace}:people:accounts`;
  const log = (account: string) => `${namespace}:people:log:${account}`;
  const texts = (fields: Record<string, unknown> | null) => Object.fromEntries(Object.entries(fields ?? {}).map(([field, value]) => [field, String(value)]));
  return {
    async agree(account, { version, now, person, named }) {
      const result = Number(await redis.eval(ACTIVITY_AGREE_SCRIPT, [accounts], [account, version, now, person, named ? 1 : 0, ACCOUNT_MS, MAX_ACCOUNTS]));
      if (result < 0) throw new Error(NO_END);
      return result === 1;
    },
    async record({ account, version, now, field, value, signIn, person }) {
      const result = Number(await redis.eval(ACTIVITY_RECORD_SCRIPT, [accounts, log(account)], [
        account, version, now, field, value, signIn?.field ?? "", signIn?.value ?? "", person ?? "",
        ENTRY_MS, ACCOUNT_MS, VISIT_GAP_MS, MAX_VISITS, MAX_ACTIONS, MAX_SIGN_INS,
      ]));
      if (result < 0) throw new Error(NO_END);
      return result === 1 ? "stored" : result === 2 ? "recent" : "unknown";
    },
    async read(account) {
      const [row, entries] = await redis.pipeline().hget(accounts, account).hgetall(log(account)).exec<[unknown, Record<string, unknown> | null]>();
      return { row: parseRow(row), log: texts(entries) };
    },
    async all() {
      const rows = await redis.hgetall<Record<string, unknown>>(accounts);
      return Object.fromEntries(Object.entries(rows ?? {}).flatMap(([account, value]) => {
        const row = parseRow(value);
        return row ? [[account, row]] : [];
      }));
    },
    async removeSignIns(account, sessions) { if (sessions.length) await redis.hdel(log(account), ...sessions.map(session => `s${session}`)); },
    async forget(account) { await redis.multi().hdel(accounts, account).del(log(account)).exec(); },
  };
}

/** For development and the browser tests, which run without a database. Never used in production. */
export function createMemoryActivityStore(now: () => number = Date.now): ActivityStore {
  const accounts = new Map<string, AccountRow & { until: number }>();
  const logs = new Map<string, Map<string, { value: string; until: number }>>();
  const rowOf = (account: string) => {
    const row = accounts.get(account);
    if (row && row.until <= now()) accounts.delete(account);
    return accounts.get(account);
  };
  const logOf = (account: string) => {
    const log = logs.get(account) ?? new Map<string, { value: string; until: number }>();
    logs.set(account, log);
    for (const [field, { until }] of log) if (until <= now()) log.delete(field);
    return log;
  };
  function keepNewest(log: Map<string, unknown>, letter: string, most: number) {
    for (const field of [...log.keys()].filter(name => name.startsWith(letter)).sort().reverse().slice(most)) log.delete(field);
  }
  return {
    async agree(account, { version, now: time, person, named }) {
      const before = rowOf(account);
      if (!before && accounts.size >= MAX_ACCOUNTS) return false;
      accounts.set(account, {
        version, agreed: before?.version === version ? before.agreed : time, since: before?.since ?? time, lastVisit: time,
        person: before && !named ? before.person : person, until: time + ACCOUNT_MS,
      });
      return true;
    },
    async record({ account, version, now: time, field, value, signIn, person }: NewEntry) {
      const row = rowOf(account);
      if (row?.version !== version) return "unknown";
      const log = logOf(account), visit = field.startsWith("v");
      const seen = signIn && log.get(signIn.field)?.value;
      if (visit && seen && time - Number(seen.split("|", 1)[0]) < VISIT_GAP_MS) return "recent";
      log.set(field, { value, until: time + ENTRY_MS });
      if (signIn) {
        log.set(signIn.field, { value: `${visit ? time : 0}|${signIn.value}`, until: time + ACCOUNT_MS });
        accounts.set(account, { ...row, lastVisit: time, person: person ?? row.person, until: time + ACCOUNT_MS });
        // Each use writes a browser anew with a full year.
        const usedAt = (name: string) => log.get(name)!.until;
        const others = [...log.keys()].filter(name => name.startsWith("s") && name !== signIn.field);
        for (const old of others.sort((a, b) => usedAt(b) - usedAt(a) || (a < b ? 1 : -1)).slice(MAX_SIGN_INS - 1)) log.delete(old);
      }
      keepNewest(log, "v", MAX_VISITS);
      keepNewest(log, "a", MAX_ACTIONS);
      return "stored";
    },
    async read(account) {
      return { row: rowOf(account) ?? null, log: Object.fromEntries([...logOf(account)].map(([field, { value }]) => [field, value])) };
    },
    async all() { return Object.fromEntries([...accounts.keys()].flatMap(account => { const row = rowOf(account); return row ? [[account, row]] : []; })); },
    async removeSignIns(account, sessions) { for (const session of sessions) logOf(account).delete(`s${session}`); },
    async forget(account) { accounts.delete(account); logs.delete(account); },
  };
}
