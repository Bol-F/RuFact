import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { Redis } from "@upstash/redis";
import { issueSession, newSession, readSession } from "#src/modules/account/server/session.ts";
import { adminAccess } from "#src/modules/admin/application/admin-access.ts";
import { ADMIN_SESSION_SECONDS, createAdminSessions } from "#src/modules/admin/application/admin-session.ts";
import { parseAdminIds } from "#src/modules/admin/domain/admin-ids.ts";
import { ADMIN_LOG_MAX, ADMIN_LOG_SECONDS, parseAdminLogEntry } from "#src/modules/admin/domain/admin-log.ts";
import { createMemoryAdminStore, createRedisAdminStore } from "#src/modules/admin/infrastructure/admin-store.ts";
import { handleAdminHolidays } from "#src/modules/admin/server/holidays-http.ts";
import { HOLIDAY_CALENDAR } from "#src/modules/holidays/domain/calendar-days.ts";
import { createHolidayService } from "#src/modules/holidays/application/holiday-service.ts";
import { createMemoryHolidayStore } from "#src/modules/holidays/infrastructure/holiday-store.ts";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";

const secret = "test-only-session-secret-with-32-bytes!!";
const ADMIN = 777, STRANGER = 778, SECOND_ADMIN = 779;
const START = 1_800_000_000_000;
const names = { uz: "Yangi yil", ru: "Новый год", en: "New Year" };
const holiday = { names, decoration: "snow", from: "2026-12-25", to: "2027-01-14", on: true };

function sessionsAt(clock = { now: START }, store = createMemoryAdminStore(() => clock.now), key = secret) {
  return { clock, store, sessions: createAdminSessions({ store, secret: key, now: () => clock.now }) };
}

test("admins are numeric IDs, and one malformed entry lets nobody in", () => {
  assert.deepEqual([...parseAdminIds("777")], [777]);
  assert.deepEqual([...parseAdminIds(" 777 , 779, ")], [777, 779]);
  for (const bad of [undefined, "", " ", ",", "@owner", "777,@owner", "777 779", "777;779", "0777", "-777", "7.5", "0", "1e3", "9".repeat(17), String(2 ** 52),
    Array.from({ length: 11 }, (_, index) => index + 1).join(",")]) assert.equal(parseAdminIds(bad).size, 0, String(bad));
});

test("an admin session needs its own signature, runs out after 12 hours, and ends on sign-out", async () => {
  const { clock, store, sessions } = sessionsAt();
  const token = await sessions.open(ADMIN, "telegram-hash-1");
  const ticket = sessions.read(token);
  assert.equal(ticket.id, ADMIN);
  assert.equal(await sessions.isOpen(ticket), true);

  const parts = token.split(".");
  const swap = (index, value) => parts.map((part, at) => at === index ? value : part).join(".");
  for (const forged of [swap(0, "v1"), swap(1, String(STRANGER)), swap(2, String(Number(parts[2]) + 999)), swap(3, "guess"), swap(4, "A".repeat(43)), `${token}x`, `${token}.x`,
    "", "a1", null, undefined, 42, "x".repeat(300)]) assert.equal(sessions.read(forged), null, String(forged).slice(0, 40));
  assert.equal(sessionsAt(clock, store, "another-session-secret-with-32-bytes!!!!").sessions.read(token), null, "signed with another secret");

  // The two kinds of cookie are signed with different keys, so neither can stand in for the other.
  assert.equal(sessions.read(issueSession(newSession(ADMIN, clock.now), clock.now, secret)), null);
  assert.equal(readSession(token, clock.now, secret), null);

  clock.now += (ADMIN_SESSION_SECONDS - 1) * 1000;
  assert.equal(await sessions.isOpen(sessions.read(token)), true);
  clock.now += 1000;
  assert.equal(sessions.read(token), null, "12 hours are over");
  assert.equal(await sessions.isOpen(ticket), false, "the server has forgotten it as well");

  const next = await sessions.open(ADMIN, "telegram-hash-2");
  await sessions.close(next);
  assert.equal(await sessions.isOpen(sessions.read(next)), false, "a copy of the cookie is worthless after signing out");
  await sessions.close("not a token");
});

test("the panel is open in one browser at a time, and signing out there closes every copy of its cookie", async () => {
  const { sessions } = sessionsAt();
  const open = async token => sessions.isOpen(sessions.read(token));
  const first = await sessions.open(ADMIN, "computer"), colleague = await sessions.open(SECOND_ADMIN, "colleague");
  const second = await sessions.open(ADMIN, "phone");
  assert.equal(await open(second), true);
  assert.equal(await open(first), false, "confirming on the phone closes the panel on the computer");
  assert.equal(await open(colleague), true, "another admin's panel stays open");

  await sessions.close(first);
  assert.equal(await open(second), true, "whoever kept the replaced cookie cannot close the new panel with it");
  await sessions.close(second);
  assert.equal(await open(second), false, "signing out where the panel is open closes it for every copy");
  assert.equal(await open(colleague), true);
});

test("the same signed Telegram data opens the panel only once", async () => {
  const { sessions } = sessionsAt();
  assert.ok(await sessions.open(ADMIN, "telegram-hash"));
  assert.equal(await sessions.open(ADMIN, "telegram-hash"), null);
  assert.ok(await sessions.open(ADMIN, "another-hash"));
});

test("only the admin with an open admin session gets in", async () => {
  const { clock, store, sessions } = sessionsAt();
  const token = await sessions.open(ADMIN, "hash");
  const admins = new Set([ADMIN, SECOND_ADMIN]);
  const signedIn = { state: "in" };
  const state = async ({ id = ADMIN, ordinary = signedIn, ...input }) => (await adminAccess({
    ticket: id === null ? null : newSession(id, clock.now), check: async () => ordinary, token, admins, sessions, ...input,
  })).state;
  assert.equal(await state({}), "open");

  assert.equal(await state({ id: null }), "none", "signed out, even with a valid admin cookie");
  assert.equal(await state({ id: STRANGER }), "none", "a stranger with the admin's cookie");
  assert.equal(await state({ id: STRANGER, token: null }), "none");
  assert.equal(await state({ admins: new Set() }), "none", "nobody is an admin while the setting is empty");
  assert.equal(await state({ admins: new Set([SECOND_ADMIN]) }), "none", "removed from the setting");
  assert.equal(await state({ id: STRANGER, sessions: null }), "none", "a stranger learns nothing from a missing database either");
  assert.equal(await state({ id: STRANGER, check: () => assert.fail("a stranger's request reached the database") }), "none");

  assert.equal(await state({ ordinary: { state: "out" } }), "none", "the ordinary sign-in was ended, so not even the question is shown");
  assert.equal(await state({ ordinary: { state: "out" }, token: null }), "none");
  for (const unsure of ["silent", "busy"]) assert.equal(await state({ ordinary: { state: unsure } }), "unavailable", "nobody gets in while that is unknown");

  assert.equal(await state({ token: null }), "confirm", "the ordinary 400-day sign-in is not enough");
  assert.equal(await state({ token: "forged" }), "confirm");
  assert.equal(await state({ id: SECOND_ADMIN }), "confirm", "another admin's cookie");
  assert.equal(await state({ sessions: null }), "unavailable");
  const broken = createAdminSessions({ store: { ...store, sessionOf: async () => { throw new Error("down"); } }, secret, now: () => clock.now });
  assert.equal(await state({ sessions: broken }), "unavailable", "a database that does not answer lets nobody in");
  await sessions.close(token);
  assert.equal(await state({}), "confirm");
});

test("the database never holds the cookie, forgets sessions by itself and keeps a bounded log", async t => {
  const clock = { now: START };
  const database = createFakeUpstash({ now: () => clock.now });
  t.mock.method(globalThis, "fetch", database.fetch);
  const store = createRedisAdminStore(new Redis({ url: "https://redis.example.invalid", token: "fake", retry: false }), "site");
  const { sessions } = sessionsAt(clock, store);
  const token = await sessions.open(ADMIN, "telegram-hash");
  assert.equal(await sessions.isOpen(sessions.read(token)), true);
  assert.equal(await sessions.open(ADMIN, "telegram-hash"), null);
  const stored = JSON.stringify([...database.data]);
  assert.ok(!stored.includes(token.split(".")[3]) && !stored.includes("telegram-hash"));
  for (const [key, item] of database.data) assert.ok(item.until < Infinity, `${key} never runs out`);

  await store.writeLog({ at: clock.now, admin: ADMIN, action: "sign-in" });
  await store.writeLog({ at: clock.now + 1, admin: ADMIN, action: "holiday-add", names });
  assert.deepEqual((await store.latestLog(20, clock.now)).map(entry => entry.action), ["holiday-add", "sign-in"]);
  assert.deepEqual((await store.latestLog(1, clock.now))[0], { at: clock.now + 1, admin: ADMIN, action: "holiday-add", names });
  const old = clock.now;
  clock.now += ADMIN_LOG_SECONDS * 1000 - 500;
  await store.writeLog({ at: clock.now, admin: ADMIN, action: "holiday-on", names });
  assert.equal((await store.latestLog(20, clock.now)).length, 3);
  // The new entry gives the whole list another year. The old ones must go all the same, although nobody writes any more.
  clock.now += 1_000;
  assert.deepEqual((await store.latestLog(20, clock.now)).map(entry => entry.action), ["holiday-on"], "a year later the old entries are gone");
  assert.equal(database.data.get("site:admin:log").value[JSON.stringify({ at: old, admin: ADMIN, action: "sign-in" })], undefined, "from the database too");
  assert.ok(database.commands.some(([command, , , last]) => command === "ZREMRANGEBYRANK" && Number(last) === -ADMIN_LOG_MAX - 1));

  for (let count = 0; count < 120; count += 1) assert.equal(await store.allow(ADMIN), true);
  assert.equal(await store.allow(ADMIN), false);
  clock.now += 60_000;
  assert.equal(await store.allow(ADMIN), true);

  // Written out on purpose: under other names, open sessions and the log would no longer be found.
  assert.deepEqual([...new Set(database.commands.map(([, key]) => key.replace(/[0-9a-f]{64}/u, "<hash>")))],
    ["site:admin:login:<hash>", "site:admin:session:777", "site:admin:log", "site:admin:openings", "site:admin:rate:777"]);

  clock.now = START;
  await sessions.close(token);
  assert.equal(await sessions.isOpen(sessions.read(token)), false);
});

test("a log entry from the database is checked before it is shown", () => {
  assert.equal(parseAdminLogEntry({ at: START, admin: ADMIN, action: "launch" }), null);
  assert.equal(parseAdminLogEntry({ at: "now", admin: ADMIN, action: "sign-in" }), null);
  assert.equal(parseAdminLogEntry("text"), null);
  assert.deepEqual(parseAdminLogEntry({ at: START, admin: ADMIN, action: "holiday-on", names: { uz: 1 } }), { at: START, admin: ADMIN, action: "holiday-on" });
});

// ---------- The route ----------
const ORIGIN = "https://rufact.example";
function request(body, { method = "POST", headers = {}, raw } = {}) {
  return new Request(`${ORIGIN}/api/admin/holidays`, {
    method,
    headers: { host: "rufact.example", origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "application/json", ...headers },
    body: method === "GET" || method === "HEAD" ? undefined : raw ?? JSON.stringify(body),
  });
}
function panel({ calendar, ...overrides } = {}) {
  let ids = 0;
  const log = [], refreshed = [];
  const service = createHolidayService({ store: createMemoryHolidayStore(), newId: () => `holiday-${ids += 1}`, calendar, today: () => "2027-01-10" });
  const deps = {
    access: async () => ({ state: "open", id: ADMIN }),
    allow: async () => true,
    holidays: () => service,
    log: async entry => { log.unshift(entry); },
    latest: async () => log,
    changed: () => refreshed.push(true),
    now: () => START,
    ...overrides,
  };
  return { service, log, refreshed, call: (...input) => handleAdminHolidays(request(...input), deps) };
}

test("whoever is not the admin gets an empty 404 for every method, and nothing is touched", async () => {
  const touched = () => assert.fail("a stranger's request reached the panel");
  const { call } = panel({ access: async () => ({ state: "none" }), allow: touched, holidays: touched, log: touched, latest: touched, changed: touched });
  for (const method of ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
    const response = await call({ action: "save", holiday }, { method });
    assert.equal(response.status, 404, method);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("allow"), null);
  }
});

test("the admin's old sign-in alone changes nothing, and neither does a silent database", async () => {
  for (const [state, status, error] of [["confirm", 401, "confirm"], ["unavailable", 503, "unavailable"]]) {
    const { call, service } = panel({ access: async () => ({ state, id: ADMIN }) });
    const response = await call({ action: "save", holiday });
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error });
    assert.deepEqual(await service.list(), []);
  }
});

test("another site cannot act through the admin's browser", async () => {
  const { call, service } = panel();
  for (const headers of [{ origin: "https://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }]) {
    assert.equal((await call({ action: "save", holiday }, { headers })).status, 403, JSON.stringify(headers));
  }
  const noOrigin = new Request(`${ORIGIN}/api/admin/holidays`, { method: "POST", headers: { host: "rufact.example", "content-type": "application/json" }, body: "{}" });
  assert.equal((await handleAdminHolidays(noOrigin, { access: async () => ({ state: "open", id: ADMIN }) })).status, 403);
  assert.equal((await call({ action: "save", holiday }, { headers: { "content-type": "text/plain" } })).status, 415);
  assert.deepEqual(await service.list(), []);
});

test("bad requests are refused with a reason", async () => {
  const { call, log, refreshed } = panel();
  const answer = async (...input) => { const response = await call(...input); return [response.status, (await response.json()).error]; };
  assert.deepEqual(await answer(null, { method: "GET" }), [405, "method"]);
  assert.deepEqual(await answer(null, { raw: "{" }), [400, "invalid"]);
  assert.deepEqual(await answer([]), [400, "invalid"]);
  assert.deepEqual(await answer({ action: "save", holiday: { ...holiday, names: { uz: "x".repeat(5_000) } } }), [413, "large"]);
  assert.deepEqual(await answer({ action: "drop-everything" }), [400, "invalid"]);
  assert.deepEqual(await answer({ action: "switch", id: "holiday-1", on: "yes" }), [400, "invalid"]);
  assert.deepEqual(await answer({ action: "remove" }), [400, "invalid"]);
  assert.deepEqual(await answer({ action: "remove", id: { $ne: null } }), [400, "invalid"]);
  assert.deepEqual(await answer({ action: "remove", id: "holiday-1" }), [410, "missing"]);
  assert.deepEqual(await answer({ action: "save", id: "holiday-1", holiday }), [410, "missing"]);
  const wrong = await call({ action: "save", holiday: { ...holiday, to: "2026-01-01" } });
  assert.deepEqual([wrong.status, await wrong.json()], [400, { error: "invalid", problems: { to: "order" } }]);
  assert.deepEqual([log.length, refreshed.length], [0, 0]);
  assert.equal((await panel({ allow: async () => false }).call({ action: "save", holiday })).status, 429);
  assert.equal((await panel({ holidays: () => null }).call({ action: "save", holiday })).status, 503);
  assert.equal((await panel({ allow: async () => { throw new Error("down"); } }).call({ action: "save", holiday })).status, 503);
});

test("the admin adds, changes, switches and removes a holiday, and every change is logged and published", async () => {
  const { call, log, refreshed } = panel();
  const act = async body => { const response = await call(body); assert.equal(response.status, 200); return response.json(); };
  const added = await act({ action: "save", holiday });
  assert.deepEqual(added.holidays, [{ id: "holiday-1", ...holiday }]);
  assert.deepEqual(added.log, [{ at: START, admin: ADMIN, action: "holiday-add", names }]);
  assert.equal((await act({ action: "save", id: "holiday-1", holiday: { ...holiday, to: "2027-01-08" } })).holidays[0].to, "2027-01-08");
  assert.equal((await act({ action: "switch", id: "holiday-1", on: false })).holidays[0].on, false);
  assert.equal((await act({ action: "switch", id: "holiday-1", on: true })).holidays[0].on, true);
  assert.deepEqual((await act({ action: "remove", id: "holiday-1" })).holidays, []);
  assert.deepEqual(log.map(entry => entry.action), ["holiday-remove", "holiday-on", "holiday-off", "holiday-change", "holiday-add"]);
  assert.equal(refreshed.length, 5);
});

test("the admin moves a holiday of the calendar, takes that back, and can never move one that is not in it", async () => {
  const { call, log, refreshed } = panel({ calendar: HOLIDAY_CALENDAR });
  const act = async body => { const response = await call(body); return [response.status, await response.json()]; };
  const navruz = answer => answer.holidays.find(({ id }) => id === "auto-navruz");
  const [, usual] = await act({ action: "switch", id: "auto-navruz", on: true });
  const { from, to } = navruz(usual);
  const [status, moved] = await act({ action: "dates", id: "auto-navruz", dates: { from: "2027-03-20", to: "2027-03-23" } });
  assert.deepEqual([status, navruz(moved).from, navruz(moved).to, moved.log[0].action], [200, "2027-03-20", "2027-03-23", "holiday-change"]);
  assert.deepEqual((({ from, to }) => [from, to])(navruz((await act({ action: "dates", id: "auto-navruz", dates: null }))[1])), [from, to]);
  assert.deepEqual([log.length, refreshed.length], [3, 3]);

  for (const dates of [{ from: "2027-03-23", to: "2027-03-20" }, { from: "2027-02-30", to: "2027-03-20" }, { from: "2030-03-20", to: "2030-03-21" }, { from: "2027-01-01", to: "2027-12-31" }, {}, "soon"]) {
    const [refused, { error }] = await act({ action: "dates", id: "auto-navruz", dates });
    assert.deepEqual([refused, error], [400, "invalid"], JSON.stringify(dates));
  }
  await act({ action: "save", holiday });
  for (const id of ["holiday-1", "nowhere-1"]) assert.equal((await act({ action: "dates", id, dates: { from: "2027-03-20", to: "2027-03-21" } }))[0], 410);
  // A holiday of the calendar can be switched off, but not removed or rewritten.
  for (const body of [{ action: "remove", id: "auto-navruz" }, { action: "save", id: "auto-navruz", holiday }]) assert.equal((await act(body))[0], 410);
  assert.equal(refreshed.length, 4);
});

test("a change that was saved is not reported as failed when only the log is down", async t => {
  t.mock.method(console, "error", () => undefined);
  const { call, service } = panel({ log: async () => { throw new Error("down"); } });
  const response = await call({ action: "save", holiday });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).holidays.length, 1);
  assert.equal((await service.list()).length, 1);
  assert.equal(console.error.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(console.error.mock.calls[0].arguments), /777|Yangi/u, "no personal data in the server log");
});

// ---------- Nothing under /admin without the check ----------
function filesUnder(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    .map(entry => `${entry.parentPath}/${entry.name}`.replaceAll("\\", "/"));
}
/** Git on Windows may write other line ends. */
const sourceOf = file => readFileSync(file, "utf8").replaceAll("\r\n", "\n");

test("every admin page and every admin route asks for the admin first", () => {
  const routes = filesUnder("src/app/api/admin");
  assert.ok(routes.length >= 1);
  for (const file of routes) {
    const source = sourceOf(file);
    assert.match(file, /\/route\.ts$/u, `${file}: only routes live here`);
    assert.match(source, /access: adminAccessFor\b/u, `${file} does not pass the admin check to its handler`);
    assert.doesNotMatch(source, /export (?:async )?(?:function|const|let|var) (?:GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\b/u, `${file} exports a method of its own`);
    for (const method of ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
      assert.match(source, new RegExp(`\\bguarded as ${method}\\b`, "u"), `${file}: ${method} is not guarded`);
    }
  }
  const pages = filesUnder("src/app/admin");
  assert.ok(pages.length >= 1);
  for (const file of pages) {
    const source = sourceOf(file);
    assert.match(file, /\/page\.tsx$/u, `${file}: a layout or a loading page would show something before the check`);
    const check = source.indexOf("await adminAccessFor("), refusal = source.indexOf("notFound()");
    assert.ok(check > 0 && refusal > check, `${file} does not refuse strangers`);
    // The page and its metadata alike: nothing may run, let alone be sent, before the refusal.
    const exported = [...source.matchAll(/^export (?:default )?(?:async )?function (\w+)\([^)]*\)[^{]*\{\n\s*(.*)$/gmu)];
    assert.equal(exported.length, source.match(/^export (?!const dynamic = "force-dynamic";)/gmu).length, `${file} exports something this test cannot check`);
    for (const [, name, first] of exported) assert.match(first, /^(?:const access = )?await requireAdmin\(\);$/u, `${file}: ${name} does not ask for the admin first`);
  }
});
