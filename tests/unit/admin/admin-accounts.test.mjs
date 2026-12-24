import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { Redis } from "@upstash/redis";
import { createEndedSessions, sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { createMemoryEndedSessionStore } from "#src/modules/account/infrastructure/ended-session-store.ts";
import { newSession } from "#src/modules/account/server/session.ts";
import { createActivityService } from "#src/modules/activity/application/activity-service.ts";
import { createMemoryActivityStore } from "#src/modules/activity/infrastructure/activity-store.ts";
import { createAccountPanel } from "#src/modules/admin/application/account-panel.ts";
import { accountsCopy } from "#src/modules/admin/copy/accounts-copy.ts";
import { findAccounts, isAccountKey } from "#src/modules/admin/domain/accounts.ts";
import { ADMIN_LOG_SECONDS, OPENINGS_MAX, parseAdminLogEntry } from "#src/modules/admin/domain/admin-log.ts";
import { createMemoryAdminStore, createRedisAdminStore } from "#src/modules/admin/infrastructure/admin-store.ts";
import { handleAdminAccounts } from "#src/modules/admin/server/accounts-http.ts";
import { createPlanService } from "#src/modules/billing/application/plan-service.ts";
import { createRedisPlanStore } from "#src/modules/billing/infrastructure/plans-store.ts";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";

const secret = "test-only-session-secret-with-32-bytes!!";
const SITE = "https://rufact.example", START = 1_800_000_000_000, DAY = 86_400_000;
const ADMIN = 777, DILNOZA = 1001, OTABEK = 1002;
const device = { kind: "phone", system: "Android", browser: "Chrome 143", model: "Pixel 9" };
const visit = { place: { ip: "203.0.113.7", country: "UZ", city: "Tashkent" }, device, locale: "uz", page: "/" };

/** Two people and the admin have agreed; Dilnoza uses two browsers and has one more from before. */
async function site(overrides = {}) {
  const clock = { now: START };
  const now = () => clock.now;
  const sessions = createEndedSessions({ store: createMemoryEndedSessionStore(), secret, now });
  const records = createActivityService({ store: createMemoryActivityStore(now), secret, now });
  const store = createMemoryAdminStore(now);
  const [phone, computer, before] = [1, 2, 3].map(() => newSession(DILNOZA, START - DAY));
  const own = newSession(ADMIN, START);
  await records.agree({ id: DILNOZA, name: "Dilnoza", username: "dilnoza_k" });
  await records.visit(phone, visit);
  await records.visit(computer, { ...visit, device: { kind: "computer" } });
  await records.action(DILNOZA, "check");
  clock.now += 1_000;
  await records.agree({ id: OTABEK, name: "Otabek" });
  clock.now += 1_000;
  await records.agree({ id: ADMIN, name: "Admin" });
  await records.visit(own, visit);
  const deps = {
    access: async () => ({ state: "open", id: ADMIN }), allow: async () => true,
    records: () => records, sessions: () => sessions, log: entry => store.writeLog(entry), now, ...overrides,
  };
  const panel = more => createAccountPanel({
    records, sessions, openings: store, now, texts: async (id, agreed) => ({ checks: [{ id: "check-0001", at: agreed, text: `text of ${id}` }], chats: [], closed: 2 }),
    plans: async ids => ids.map(id => id === DILNOZA ? { plan: "pro", expiresAt: START + DAY } : null), ...more,
  });
  const request = (body, { method = "POST", headers = {} } = {}) => new Request(`${SITE}/api/admin/accounts`, {
    method, headers: { host: "rufact.example", origin: SITE, "sec-fetch-site": "same-origin", "content-type": "application/json", ...headers },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body),
  });
  return {
    clock, sessions, records, store, phone, computer, before, own, panel, key: records.keyOf(DILNOZA),
    async call(...input) {
      const response = await handleAdminAccounts(request(...input), deps);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : text };
    },
  };
}

test("whoever is not the admin gets an empty 404 for every method, and nothing is read", async () => {
  const touched = () => assert.fail("a stranger's request reached the records");
  const { call, key } = await site({ access: async () => ({ state: "none" }), allow: touched, records: touched, sessions: touched, log: touched });
  for (const method of ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
    assert.deepEqual(await call({ action: "end-all", account: key }, { method }), { status: 404, body: "" }, method);
  }
});

test("without a fresh confirmation, from another site or above the limit, nobody is signed out", async () => {
  for (const [state, status] of [["confirm", 401], ["unavailable", 503]]) {
    const { call, key, sessions, phone } = await site({ access: async () => ({ state, id: ADMIN }) });
    assert.deepEqual(await call({ action: "end-all", account: key }), { status, body: { error: state } });
    assert.equal(await sessions.isEnded(phone), false);
  }
  const { call, key, sessions, phone } = await site();
  const body = { action: "end-all", account: key };
  assert.equal((await call(body, { headers: { origin: "https://evil.example" } })).status, 403);
  assert.equal((await call(body, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.equal((await call(body, { headers: { "content-type": "text/plain" } })).status, 415);
  assert.equal((await call(body, { method: "GET" })).status, 405);
  assert.equal(await sessions.isEnded(phone), false);
  assert.equal((await (await site({ allow: async () => false })).call(body)).status, 429);
  assert.equal((await (await site({ records: () => null })).call(body)).status, 503);
});

test("the admin signs somebody out in one browser, and only in one that is on the list", async () => {
  const { call, key, clock, sessions, records, store, phone, computer, before } = await site();
  const answer = await call({ action: "end-session", account: key, session: sessionKey(phone.number) });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.signIns.map(({ session }) => session), [sessionKey(computer.number)]);
  assert.deepEqual([await sessions.isEnded(phone), await sessions.isEnded(computer)], [true, false]);
  assert.equal((await records.records(DILNOZA)).signIns.length, 1);

  // A made-up value, or one of another account, would only fill the database.
  for (const session of [sessionKey(phone.number), sessionKey(before.number), "x", undefined, { $ne: null }]) {
    assert.deepEqual(await call({ action: "end-session", account: key, session }), { status: 410, body: { error: "missing" } });
  }
  assert.equal(await sessions.isEnded(before), false);
  const log = await store.latestLog(10, clock.now);
  assert.deepEqual(log, [{ at: START + 2_000, admin: ADMIN, action: "session-end", account: key }]);
  assert.doesNotMatch(JSON.stringify(log), /Dilnoza|dilnoza_k|1001/u, "the log names nobody");
});

test("signing somebody out everywhere also ends sign-ins that are in no list, and touches nobody else", async () => {
  const { call, key, sessions, store, phone, computer, before, own, clock } = await site();
  assert.deepEqual(await call({ action: "end-all", account: key }), { status: 200, body: { signIns: [] } });
  for (const ticket of [phone, computer, before]) assert.equal(await sessions.isEnded(ticket), true);
  assert.equal(await sessions.isEnded(own), false);
  assert.equal(await sessions.isEnded(newSession(DILNOZA, clock.now + 1)), false, "a new sign-in works");
  assert.deepEqual((await store.latestLog(10, clock.now)).map(({ action }) => action), ["sessions-end"]);
});

test("wrong requests change nothing: unknown accounts, unknown actions, the admin's own account", async () => {
  const { call, key, clock, records, sessions, store, own } = await site();
  assert.equal((await call({ action: "delete", account: key })).status, 400);
  for (const account of [undefined, "", "x", `${key}x`, String(DILNOZA), { $ne: null }]) assert.equal((await call({ action: "end-all", account })).status, 400);
  for (const action of ["end-all", "erase"]) assert.equal((await call({ action, account: "A".repeat(43) })).status, 410);
  assert.equal((await call({ action: "erase", account: key })).status, 410, "an account that nobody deleted cannot be erased from here");
  assert.equal((await records.records(DILNOZA)).visits.length, 2);
  assert.deepEqual(await call({ action: "end-all", account: records.keyOf(ADMIN) }), { status: 409, body: { error: "own" } });
  assert.equal(await sessions.isEnded(own), false);
  assert.deepEqual(await store.latestLog(10, clock.now), []);
});

test("somebody who was signed out is not reported as a failure when only the log is down", async t => {
  t.mock.method(console, "error", () => undefined);
  const { call, key, sessions, phone } = await site({ log: async () => { throw new Error("down"); } });
  assert.equal((await call({ action: "end-all", account: key })).status, 200);
  assert.equal(await sessions.isEnded(phone), true);
  assert.equal(console.error.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(console.error.mock.calls[0].arguments), /1001|Dilnoza|777/u);
});

test("the admin erases what is left of a deleted account at once, and that is written down", async t => {
  const { call, key, clock, records, store } = await site();
  await records.end(DILNOZA);
  for (const action of ["end-all", "end-session"]) assert.equal((await call({ action, account: key })).status, 410, "there is no sign-in left to end");
  assert.deepEqual(await call({ action: "erase", account: key }), { status: 200, body: { erased: true } });
  assert.deepEqual(await records.records(DILNOZA), { account: null, deleted: null, visits: [], actions: [], signIns: [] });
  assert.equal((await call({ action: "erase", account: key })).status, 410);
  assert.deepEqual(await store.latestLog(10, clock.now), [{ at: START + 2_000, admin: ADMIN, action: "account-erase", account: key }]);

  t.mock.method(console, "error", () => undefined);
  const silent = await site({ log: async () => { throw new Error("down"); } });
  await silent.records.end(DILNOZA);
  assert.equal((await silent.call({ action: "erase", account: silent.key })).status, 200, "done is done, also when only the log is down");
});

test("a deleted account stays in the list and can be opened until it is erased, but its texts are gone", async () => {
  const { panel, key, clock, records } = await site();
  clock.now += 1_000;
  await records.end(DILNOZA);
  const { accounts } = await panel().list();
  const row = accounts.find(account => account.key === key);
  assert.deepEqual([accounts.length, row.person.name, row.account, row.deleted.at, row.last.place.ip], [3, "Dilnoza", null, clock.now, "203.0.113.7"]);
  const opened = await panel({ texts: () => assert.fail("asked for the texts of a deleted account") }).open(ADMIN, key);
  assert.deepEqual([opened.person.name, opened.account, opened.visits.length, opened.signIns, opened.texts], ["Dilnoza", null, 2, [], null]);

  // Back again: the new account and the rest of the old one are the same line.
  clock.now += 1_000;
  await records.agree({ id: DILNOZA, name: "Dilnoza again" });
  const back = await panel().list();
  assert.deepEqual([back.accounts.length, back.accounts[0].person.name, back.accounts[0].deleted.person.name], [3, "Dilnoza again", "Dilnoza"]);
});

test("the panel shows only texts from the time since the person agreed that they may be read", async () => {
  const { panel, key, records } = await site();
  const asked = [], texts = async (id, agreed) => { asked.push([id, agreed]); return { checks: [], chats: [], closed: 0 }; };
  await panel({ texts }).open(ADMIN, key);
  // Somebody who agreed only to an older policy was told that nobody reads them.
  const older = { ...records, recordsByKey: async found => { const all = await records.recordsByKey(found); return { ...all, account: { ...all.account, current: false } }; } };
  await panel({ texts, records: older }).open(ADMIN, key);
  assert.deepEqual(asked, [[DILNOZA, START], [DILNOZA, Infinity]]);
  assert.equal((await panel({ texts: () => null }).open(ADMIN, key)).texts, null, "the site saves none");
});

test("the list names everybody who agreed, newest visit first, with their plans", async () => {
  const { panel, key } = await site();
  const { accounts, openings } = await panel().list();
  assert.deepEqual(accounts.map(({ person }) => person.name), ["Admin", "Otabek", "Dilnoza"]);
  assert.deepEqual(accounts.map(({ plan }) => plan?.plan ?? null), [null, null, "pro"]);
  assert.equal(accounts[2].key, key);
  assert.ok(accounts.every(account => isAccountKey(account.key)));
  assert.deepEqual(openings, [], "looking at the list opens nobody's records");
  await assert.rejects(panel({ plans: async () => { throw new Error("down"); } }).list(), "a list without plans would say that nobody has one");
});

test("opening somebody's records is written down first, once a day, and nothing is shown when that fails", async () => {
  const { panel, key, clock, store, sessions, phone, records } = await site();
  await sessions.end(sessionKey(phone.number));
  const opened = await panel().open(ADMIN, key);
  assert.deepEqual([opened.person.name, opened.visits.length, opened.actions.length, opened.account.saving, opened.plan.plan, opened.own], ["Dilnoza", 2, 1, true, "pro", false]);
  assert.deepEqual(opened.texts, { checks: [{ id: "check-0001", at: START, text: "text of 1001" }], chats: [], closed: 2 });
  assert.equal(opened.visits[0].place.ip, "203.0.113.7", "the admin sees whole addresses, as agreed");
  assert.equal(opened.signIns.length, 1, "a sign-in that ended is not listed");
  await panel().open(ADMIN, key);
  clock.now += DAY;
  await panel().open(ADMIN, key);
  assert.deepEqual(await store.latestOpenings(10, clock.now), [
    { day: "2027-01-16", admin: ADMIN, account: key }, { day: "2027-01-15", admin: ADMIN, account: key },
  ]);

  const order = [];
  const silent = panel({ openings: { writeOpening: async () => { throw new Error("down"); } }, plans: async () => { order.push("read"); return [null]; }, texts: async () => { order.push("texts"); return null; } });
  await assert.rejects(silent.open(ADMIN, key));
  assert.deepEqual(order, []);

  assert.equal(await panel().open(ADMIN, "A".repeat(43)), null);
  assert.equal((await panel().open(ADMIN, records.keyOf(ADMIN))).own, true);
  assert.equal((await store.latestOpenings(10, clock.now)).length, 2, "one's own records and unknown accounts are not openings");
});

test("no cookie value and no number of a sign-in is among what the panel gets", async () => {
  const { panel, key, phone, computer } = await site();
  const everything = JSON.stringify([await panel().open(ADMIN, key), await panel().list()]);
  for (const ticket of [phone, computer]) assert.ok(!everything.includes(ticket.number));
});

test("the search finds people by part of a name, @username or ID", async () => {
  const { panel } = await site();
  const { accounts } = await panel().list();
  const names = query => findAccounts(accounts, query).map(({ person }) => person.name);
  assert.deepEqual(names("  "), ["Admin", "Otabek", "Dilnoza"]);
  assert.deepEqual(names("DILN"), ["Dilnoza"]);
  assert.deepEqual(names("@dilnoza_"), ["Dilnoza"]);
  assert.deepEqual(names("100"), ["Otabek", "Dilnoza"]);
  assert.deepEqual(names("nobody"), []);
});

test("openings have their own list in the database, one line a day, for a year", async t => {
  const clock = { now: START };
  const database = createFakeUpstash({ now: () => clock.now });
  t.mock.method(globalThis, "fetch", (url, init) => database.fetch(url, init));
  const store = createRedisAdminStore(new Redis({ url: "https://redis.example.invalid", token: "fake", retry: false }), "site");
  const opening = { day: "2027-01-15", admin: ADMIN, account: "A".repeat(43) };
  await store.writeOpening(opening, clock.now);
  await store.writeOpening(opening, clock.now + 5);
  await store.writeOpening({ ...opening, account: "B".repeat(43) }, clock.now + 9);
  assert.deepEqual((await store.latestOpenings(20, clock.now)).map(({ account }) => account[0]), ["B", "A"]);
  assert.deepEqual([...database.data.keys()], ["site:admin:openings"]);
  assert.ok(database.data.get("site:admin:openings").until <= START + (ADMIN_LOG_SECONDS + 1) * 1000);
  assert.ok(database.commands.some(([command, , , last]) => command === "ZREMRANGEBYRANK" && Number(last) === -OPENINGS_MAX - 1));
  await database.fetch("https://redis.example.invalid/", { body: JSON.stringify(["ZADD", "site:admin:openings", START + 99, "broken|line"]) });
  assert.equal((await store.latestOpenings(20, clock.now)).length, 2, "a broken line is left out");

  const ended = { at: START, admin: ADMIN, action: "session-end", account: opening.account };
  for (const action of ["session-end", "sessions-end", "account-erase"]) assert.deepEqual(parseAdminLogEntry({ ...ended, action }), { ...ended, action });
  assert.deepEqual(parseAdminLogEntry({ ...ended, account: "<script>" }), { at: START, admin: ADMIN, action: "session-end" });
});

test("plans of several people come from one question, in their order, and silence is not “no plan”", async () => {
  const asked = [];
  const redis = { mget: async keys => { asked.push(keys); return [null, JSON.stringify({ plan: "plus", expiresAt: START + 1 }), { plan: "pro", expiresAt: START - 1 }]; } };
  const service = store => createPlanService({ enabled: true, store, provider: {}, now: () => START, randomReference: () => "r" });
  const plans = service(createRedisPlanStore(redis, "plans:"));
  assert.deepEqual(await plans.entitlementsOf([1, 2, 3]), [null, { plan: "plus", expiresAt: START + 1 }, null]);
  assert.deepEqual(asked, [["plans:entitlement:1", "plans:entitlement:2", "plans:entitlement:3"]]);
  assert.deepEqual(await plans.entitlementsOf([]), []);
  assert.equal(asked.length, 1, "nobody to ask about");
  await assert.rejects(service({ entitlements: async () => { throw new Error("down"); } }).entitlementsOf([1]));
});

test("the panel's texts exist in every language and say the same things", () => {
  const keys = Object.keys(accountsCopy.en).sort();
  for (const locale of ["uz", "ru", "en"]) {
    assert.deepEqual(Object.keys(accountsCopy[locale]).sort(), keys);
    for (const setting of ["PRIVACY_OPERATOR", "PRIVACY_CONTACT", "PRIVACY_DATABASE_COUNTRY"]) assert.ok(accountsCopy[locale].off.includes(setting));
  }
});
