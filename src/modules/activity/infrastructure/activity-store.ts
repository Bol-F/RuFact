import type { Redis } from "@upstash/redis";
import { AGREED, AGREED_WITHOUT_HISTORY, accountRowsKey } from "#src/modules/account/application/account-row.ts";
import type { AccountRow, ActivityStore, DeletedRow, NewEntry } from "../application/activity-service.ts";
import { ACCOUNT_MS, ENTRY_MS, MAX_ACCOUNTS, MAX_ACTIONS, MAX_SIGN_INS, MAX_VISITS, VISIT_GAP_MS } from "../domain/activity.ts";

// HSETEX writes a value together with its end. A database that does not know it writes nothing, so nothing is ever kept
// without an end. Times travel as the digits that came in, because Lua would shorten a large number.
const PUT = `local function put(key, field, value, ms)
  return redis.pcall('HSETEX', key, 'PX', ms, 'FIELDS', 1, field, value) == 1
end`;

// Answers 1 when texts are saved for this account, 2 when its owner had switched that off before and it stays off. With
// "renew" it only touches an account that has agreed to this version already, and answers 3 for every other one.
export const ACTIVITY_AGREE_SCRIPT = `-- rufact-activity-agree-v2
${PUT}
local account, version, now, person, named, lives, most, renew = unpack(ARGV)
local row = redis.call('HGET', KEYS[1], account)
local state, agreed, since, current = version, now, now, false
if row then
  local old, before, first, _, known = string.match(row, '^([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$')
  since = first
  if old == version or old == version .. '-' then state, agreed, current = old, before, true end
  if named ~= '1' then person = known end
end
if renew == '1' and not current then return 3 end
if not row and redis.call('HLEN', KEYS[1]) + redis.call('HLEN', KEYS[2]) >= tonumber(most) then return 0 end
if not put(KEYS[1], account, table.concat({state, agreed, since, now, person}, '|'), lives) then return -1 end
return state == version and 1 or 2`;

export const ACTIVITY_RECORD_SCRIPT = `-- rufact-activity-record-v2
${PUT}
local account, version, now, field, value, own, browser, named, from, seen, lives, stays, gap, visits, actions, browsers = unpack(ARGV)
local row = redis.call('HGET', KEYS[1], account)
if not row then return 0 end
local state, agreed, since, _, person = string.match(row, '^([^|]*)|([^|]*)|([^|]*)|([^|]*)|(.*)$')
if state ~= version and state ~= version .. '-' then return 0 end
local visit = string.sub(field, 1, 1) == 'v'
if visit then
  -- Only visits move this clock: the first visit after a sign-in is the one that shows a new browser.
  local before = redis.call('HGET', KEYS[2], own)
  if before and tonumber(now) - tonumber(string.match(before, '^%d+')) < tonumber(gap) then return 2 end
end
if not put(KEYS[2], field, value, lives) then return -1 end
if own ~= '' then put(KEYS[2], own, (visit and now or '0') .. '|' .. browser, stays) end
if from ~= '' then put(KEYS[3], account, from, lives) end
if seen == '1' then put(KEYS[1], account, table.concat({state, agreed, since, now, named ~= '' and named or person}, '|'), stays) end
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
  local left, used = redis.call('HPTTL', KEYS[2], 'FIELDS', #lists.s, unpack(lists.s)), {}
  for i, name in ipairs(lists.s) do used[name] = tonumber(left[i]) end
  table.sort(lists.s, function(a, b) if used[a] ~= used[b] then return used[a] > used[b] end return a > b end)
  for i = tonumber(browsers), #lists.s do table.insert(drop, lists.s[i]) end
end
if #drop > 0 then redis.call('HDEL', KEYS[2], unpack(drop)) end
return 1`;

// The row goes first, so nothing that is still on its way can be recorded. Without a row there is nothing to do, so asking
// twice does not move the 30 days. The browsers go at once: all their sign-ins end too, and the visits name the devices.
export const ACTIVITY_END_SCRIPT = `-- rufact-activity-end-v1
${PUT}
local account, version, now, lives = unpack(ARGV)
local row = redis.call('HGET', KEYS[1], account)
if not row then return 0 end
local state = string.match(row, '^([^|]*)|')
if state ~= version and state ~= version .. '-' then
  -- Whoever agreed only to an older policy was told that everything goes at once.
  redis.call('HDEL', KEYS[1], account)
  redis.call('HDEL', KEYS[3], account)
  redis.call('DEL', KEYS[2])
  return 1
end
if not put(KEYS[4], account, now .. '|' .. row, lives) then return -1 end
redis.call('HDEL', KEYS[1], account)
local browsers = {}
for _, name in ipairs(redis.call('HKEYS', KEYS[2])) do
  if string.sub(name, 1, 1) == 's' then table.insert(browsers, name) end
end
if #browsers > 0 then redis.call('HDEL', KEYS[2], unpack(browsers)) end
return 2`;

function parseRow(value: unknown): AccountRow | null {
  const [version, agreed, since, lastSeen, ...person] = typeof value === "string" ? value.split("|") : [];
  return person.length ? { version, agreed: Number(agreed), since: Number(since), lastSeen: Number(lastSeen), person: person.join("|") } : null;
}

function parseDeleted(value: unknown): DeletedRow | null {
  const text = typeof value === "string" ? value : "", cut = text.indexOf("|");
  const row = parseRow(text.slice(cut + 1));
  return row && { ...row, at: Number(text.slice(0, cut)) };
}

const NO_END = "The database gave a record no end of its own";

type Fields = Record<string, unknown> | null;
const texts = (fields: Fields) => Object.fromEntries(Object.entries(fields ?? {}).map(([field, value]) => [field, String(value)]));
const parsed = <T,>(fields: Fields, parse: (value: unknown) => T | null) => Object.fromEntries(Object.entries(fields ?? {}).flatMap(([account, value]) => {
  const row = parse(value);
  return row ? [[account, row]] : [];
}));

export function createRedisActivityStore(redis: Redis, namespace: string): ActivityStore {
  const accounts = accountRowsKey(namespace);
  const deleted = `${namespace}:people:deleted`, last = `${namespace}:people:last`;
  const log = (account: string) => `${namespace}:people:log:${account}`;
  return {
    async agree(account, { now, person, named, renew }) {
      const result = Number(await redis.eval(ACTIVITY_AGREE_SCRIPT, [accounts, deleted], [account, AGREED, now, person, named ? 1 : 0, ACCOUNT_MS, MAX_ACCOUNTS, renew ? 1 : 0]));
      if (result < 0) throw new Error(NO_END);
      return result === 1 ? "saving" : result === 2 ? "not-saving" : result === 3 ? "none" : "full";
    },
    async record({ account, now, field, value, signIn, person, from, seen }) {
      const result = Number(await redis.eval(ACTIVITY_RECORD_SCRIPT, [accounts, log(account), last], [
        account, AGREED, now, field, value, signIn?.field ?? "", signIn?.value ?? "", person ?? "", from ?? "", seen ? 1 : 0,
        ENTRY_MS, ACCOUNT_MS, VISIT_GAP_MS, MAX_VISITS, MAX_ACTIONS, MAX_SIGN_INS,
      ]));
      if (result < 0) throw new Error(NO_END);
      return result === 1 ? "stored" : result === 2 ? "recent" : "unknown";
    },
    async rows(account) {
      const [row, gone] = await redis.pipeline().hget(accounts, account).hget(deleted, account).exec<[unknown, unknown]>();
      return { row: parseRow(row), deleted: parseDeleted(gone) };
    },
    async read(account) {
      const [row, gone, entries] = await redis.pipeline().hget(accounts, account).hget(deleted, account).hgetall(log(account)).exec<[unknown, unknown, Fields]>();
      return { row: parseRow(row), deleted: parseDeleted(gone), log: texts(entries) };
    },
    async all() {
      const [rows, gone, places] = await redis.pipeline().hgetall(accounts).hgetall(deleted).hgetall(last).exec<[Fields, Fields, Fields]>();
      return { rows: parsed(rows, parseRow), deleted: parsed(gone, parseDeleted), last: texts(places) };
    },
    async isFull() {
      const [rows, gone] = await redis.pipeline().hlen(accounts).hlen(deleted).exec<[number, number]>();
      return rows + gone >= MAX_ACCOUNTS;
    },
    async removeSignIns(account, sessions) { if (sessions.length) await redis.hdel(log(account), ...sessions.map(session => `s${session}`)); },
    async end(account, now) {
      const result = Number(await redis.eval(ACTIVITY_END_SCRIPT, [accounts, log(account), last, deleted], [account, AGREED, now, ENTRY_MS]));
      if (result < 0) throw new Error(NO_END);
    },
    async erase(account, entries) {
      const everything = redis.multi().hdel(deleted, account);
      if (!entries) everything.del(log(account)).hdel(last, account);
      else if (entries.length) everything.hdel(log(account), ...entries);
      await everything.exec();
    },
  };
}

/** For development and the browser tests, which run without a database. Never used in production. */
export function createMemoryActivityStore(now: () => number = Date.now): ActivityStore {
  type Ending<T> = T & { until: number };
  const accounts = new Map<string, Ending<AccountRow>>(), deleted = new Map<string, Ending<DeletedRow>>(), last = new Map<string, Ending<{ value: string }>>();
  const logs = new Map<string, Map<string, Ending<{ value: string }>>>();
  function live<T>(map: Map<string, Ending<T>>) {
    for (const [name, { until }] of map) if (until <= now()) map.delete(name);
    return map;
  }
  const logOf = (account: string) => {
    if (!logs.has(account)) logs.set(account, new Map());
    return live(logs.get(account)!);
  };
  const agreed = (row: AccountRow | undefined): row is AccountRow => row?.version === AGREED || row?.version === AGREED_WITHOUT_HISTORY;
  function keepNewest(log: Map<string, unknown>, letter: string, most: number) {
    for (const field of [...log.keys()].filter(name => name.startsWith(letter)).sort().reverse().slice(most)) log.delete(field);
  }
  return {
    async agree(account, { now: time, person, named, renew }) {
      const before = live(accounts).get(account);
      if (renew && !agreed(before)) return "none";
      if (!before && accounts.size + live(deleted).size >= MAX_ACCOUNTS) return "full";
      const version = agreed(before) ? before.version : AGREED;
      accounts.set(account, {
        version, agreed: agreed(before) ? before.agreed : time, since: before?.since ?? time, lastSeen: time,
        person: before && !named ? before.person : person, until: time + ACCOUNT_MS,
      });
      return version === AGREED ? "saving" : "not-saving";
    },
    async record({ account, now: time, field, value, signIn, person, from, seen }: NewEntry) {
      const row = live(accounts).get(account);
      if (!agreed(row)) return "unknown";
      const log = logOf(account), visit = field.startsWith("v");
      const before = signIn && log.get(signIn.field)?.value;
      if (visit && before && time - Number(before.split("|", 1)[0]) < VISIT_GAP_MS) return "recent";
      log.set(field, { value, until: time + ENTRY_MS });
      if (from) last.set(account, { value: from, until: time + ENTRY_MS });
      if (seen) accounts.set(account, { ...row, lastSeen: time, person: person ?? row.person, until: time + ACCOUNT_MS });
      if (signIn) {
        log.set(signIn.field, { value: `${visit ? time : 0}|${signIn.value}`, until: time + ACCOUNT_MS });
        // Each use writes a browser anew with a full year.
        const usedAt = (name: string) => log.get(name)!.until;
        const others = [...log.keys()].filter(name => name.startsWith("s") && name !== signIn.field);
        for (const old of others.sort((a, b) => usedAt(b) - usedAt(a) || (a < b ? 1 : -1)).slice(MAX_SIGN_INS - 1)) log.delete(old);
      }
      keepNewest(log, "v", MAX_VISITS);
      keepNewest(log, "a", MAX_ACTIONS);
      return "stored";
    },
    async rows(account) { return { row: live(accounts).get(account) ?? null, deleted: live(deleted).get(account) ?? null }; },
    async read(account) {
      return {
        row: live(accounts).get(account) ?? null, deleted: live(deleted).get(account) ?? null,
        log: Object.fromEntries([...logOf(account)].map(([field, { value }]) => [field, value])),
      };
    },
    async all() {
      return { rows: Object.fromEntries(live(accounts)), deleted: Object.fromEntries(live(deleted)), last: Object.fromEntries([...live(last)].map(([account, { value }]) => [account, value])) };
    },
    async isFull() { return live(accounts).size + live(deleted).size >= MAX_ACCOUNTS; },
    async removeSignIns(account, sessions) { for (const session of sessions) logOf(account).delete(`s${session}`); },
    async end(account, time) {
      const row = live(accounts).get(account);
      if (!row) return;
      accounts.delete(account);
      if (!agreed(row)) { logs.delete(account); last.delete(account); return; }
      deleted.set(account, { ...row, at: time, until: time + ENTRY_MS });
      for (const field of logOf(account).keys()) if (field.startsWith("s")) logOf(account).delete(field);
    },
    async erase(account, entries) {
      deleted.delete(account);
      if (!entries) { logs.delete(account); last.delete(account); return; }
      for (const field of entries) logOf(account).delete(field);
    },
  };
}
