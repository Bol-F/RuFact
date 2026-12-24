import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { Redis } from "@upstash/redis";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { newSession } from "#src/modules/account/server/session.ts";
import { createActivityService } from "#src/modules/activity/application/activity-service.ts";
import {
  ACCOUNT_DAYS, ACCOUNT_MS, ENTRY_DAYS, ENTRY_MS, erasedAt, MAX_ACCOUNTS, MAX_ACTIONS, MAX_SIGN_INS, MAX_VISITS, VISIT_GAP_MS, visitedPage,
} from "#src/modules/activity/domain/activity.ts";
import { createMemoryActivityStore, createRedisActivityStore } from "#src/modules/activity/infrastructure/activity-store.ts";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";

const secret = "test-only-session-secret-with-32-bytes!!";
const START = 1_800_000_000_000, MINUTE = 60_000, DAY = 86_400_000;
const phone = { kind: "phone", browser: "Chrome 143", system: "Android" }, computer = { kind: "computer", browser: "Firefox 146", system: "Windows" };
const person = { id: 777_123_456, name: "Dilnoza", username: "dilnoza" };
const place = { ip: "203.0.113.7", country: "UZ", city: "Tashkent" }, elsewhere = { ip: "198.51.100.9", country: "KZ" };
const visit = (device = phone, page = "/") => ({ place, device, locale: "ru", page });
const NOTHING = { account: null, deleted: null, visits: [], actions: [], signIns: [] };

function serviceAt(clock, store) { return { clock, store, service: createActivityService({ store, secret, now: () => clock.now }) }; }

/** Every rule holds for the memory of a development server and for the database, whose scripts the tests know in JavaScript. */
const STORES = {
  "in memory": () => { const clock = { now: START }; return serviceAt(clock, createMemoryActivityStore(() => clock.now)); },
  "in the database": t => {
    const clock = { now: START }, database = createFakeUpstash({ now: () => clock.now });
    t.mock.method(globalThis, "fetch", database.fetch);
    return { ...serviceAt(clock, createRedisActivityStore(new Redis({ url: "https://redis.example.invalid", token: "fake", retry: false }), "site")), database };
  },
};
function both(name, rule) {
  for (const [where, open] of Object.entries(STORES)) test(`${name} (${where})`, t => rule(open(t), t));
}

both("nothing is recorded about somebody who did not agree", async ({ clock, service }) => {
  const ticket = newSession(person.id, clock.now);
  const everything = () => Promise.all([service.visit(ticket, visit()), service.signIn(ticket, person, { place, device: phone }), service.action(person.id, "check"), service.action(person.id, "bot-check")]);
  assert.deepEqual(await everything(), Array(4).fill("unknown"));
  await service.end(person.id);
  assert.equal(await service.erase(service.keyOf(person.id)), false);
  assert.deepEqual([await service.records(person.id), await service.accounts()], [NOTHING, []]);
});

test("nothing new is recorded about somebody who agreed only to an older policy, and what is there goes at once", async t => {
  const { clock, service, database } = STORES["in the database"](t);
  const ticket = newSession(person.id, clock.now);
  await service.agree(person);
  await service.visit(ticket, visit());
  const people = database.data.get("site:people:accounts").value, key = service.keyOf(person.id);
  for (const older of ["1", "", "20", "2--", "-"]) {
    people[key] = people[key].replace(/^[^|]*/u, older);
    clock.now += VISIT_GAP_MS;
    assert.deepEqual(await Promise.all([service.visit(ticket, visit()), service.signIn(ticket, person, { device: phone }), service.action(person.id, "check")]), Array(3).fill("unknown"), older);
    const records = await service.records(person.id);
    assert.deepEqual([records.account.current, records.account.saving, records.visits.length, records.actions.length], [false, false, 1, 0], "the person still finds everything");
  }
  // It was promised that all of it goes at once.
  await service.end(person.id);
  assert.deepEqual([await service.records(person.id), await service.accounts()], [NOTHING, []]);
  assert.deepEqual(["accounts", "deleted", "last"].map(list => Object.keys(database.data.get(`site:people:${list}`)?.value ?? {})), [[], [], []]);
});

test("agreeing to a newer policy begins a new agreement of the same account", async t => {
  const { clock, service, database } = STORES["in the database"](t);
  await service.agree(person);
  const people = database.data.get("site:people:accounts").value, key = service.keyOf(person.id);
  people[key] = people[key].replace(/^2/u, "1");
  clock.now += DAY;
  assert.equal(await service.agree({ id: person.id }), "saving");
  const { account } = await service.records(person.id);
  assert.deepEqual(account, { person, agreed: START + DAY, current: true, saving: true, since: START, lastSeen: START + DAY });
});

both("a person's visits, actions and browsers come back, newest first, and belong to nobody else", async ({ clock, service }) => {
  const here = newSession(person.id, clock.now), there = newSession(person.id, clock.now);
  assert.equal(await service.agree(person), "saving");
  assert.equal(await service.visit(here, visit()), "stored");
  clock.now += MINUTE;
  assert.equal(await service.action(person.id, "check"), "stored");
  clock.now += 1;
  assert.equal(await service.signIn(there, { ...person, name: "Dilnoza K." }, { place: elsewhere, device: computer }), "stored");
  assert.deepEqual((await service.accounts())[0].last, { place: elsewhere, device: computer });
  clock.now += 2_000;
  assert.equal(await service.visit(there, visit(computer, "/account")), "stored", "the first visit of a new browser is never lost to the sign-in just before");
  clock.now += 1;
  assert.equal(await service.action(person.id, "sign-out", { place: elsewhere, device: computer }), "stored");
  const { account, deleted, visits, actions, signIns } = await service.records(person.id);
  const lastVisit = clock.now - 1;
  assert.deepEqual([account, deleted], [{ person: { ...person, name: "Dilnoza K." }, agreed: START, current: true, saving: true, since: START, lastSeen: lastVisit }, null]);
  assert.deepEqual(visits, [{ at: lastVisit, ...visit(computer, "/account") }, { at: START, ...visit() }]);
  assert.deepEqual(actions, [
    { at: clock.now, kind: "sign-out", place: elsewhere, device: computer }, { at: START + MINUTE + 1, kind: "sign-in", place: elsewhere, device: computer }, { at: START + MINUTE, kind: "check" },
  ]);
  assert.deepEqual(signIns, [
    { session: sessionKey(there.number), started: START, lastVisit, device: computer },
    { session: sessionKey(here.number), started: START, lastVisit: START, device: phone },
  ]);
  assert.deepEqual(await service.records(person.id + 1), NOTHING);
  assert.deepEqual((await service.accounts()).map(({ key, account, deleted, last }) => [key, account.person.name, deleted, last]), [[service.keyOf(person.id), "Dilnoza K.", null, { place, device: computer }]], "the last place is that of the last visit or sign-in");
});

both("one visit lasts until half an hour without it, for each browser by itself", async ({ clock, service }) => {
  const here = newSession(person.id, clock.now), there = newSession(person.id, clock.now);
  await service.agree(person);
  await service.visit(here, visit());
  clock.now += VISIT_GAP_MS - 1;
  assert.equal(await service.visit(here, visit()), "recent");
  assert.equal(await service.visit(there, visit(computer)), "stored");
  await service.action(person.id, "chat");
  clock.now += 1;
  assert.equal(await service.visit(here, visit()), "stored", "an action does not move the clock of the visits");
  assert.equal((await service.records(person.id)).visits.length, 3);
});

both("everything ends by itself: entries and the last place after 30 days, browsers and the account a year after the last use", async ({ clock, service }) => {
  assert.deepEqual([ENTRY_MS / DAY, ACCOUNT_MS / DAY], [ENTRY_DAYS, ACCOUNT_DAYS]);
  const ticket = newSession(person.id, clock.now);
  await service.agree(person);
  await service.visit(ticket, visit());
  await service.action(person.id, "check");
  clock.now = START + ENTRY_MS - 1;
  assert.deepEqual((({ visits, actions }) => [visits.length, actions.length])(await service.records(person.id)), [1, 1]);
  assert.deepEqual((await service.accounts())[0].last, { place, device: phone });
  clock.now += 1;
  const month = await service.records(person.id);
  assert.deepEqual([month.visits, month.actions, month.signIns.length, month.account.person.id, (await service.accounts())[0].last], [[], [], 1, person.id, null]);
  // On the site the visit starts the year again. Whoever uses only the bot has no visits, so there each use does.
  clock.now = START + ACCOUNT_MS - 1;
  await service.action(person.id, "check");
  assert.equal((await service.records(person.id)).account.lastSeen, START);
  await service.action(person.id, "bot-check");
  clock.now += 1;
  assert.deepEqual((({ account, signIns }) => [account?.lastSeen, signIns])(await service.records(person.id)), [START + ACCOUNT_MS - 1, []]);
  clock.now += ACCOUNT_MS;
  assert.deepEqual([(await service.records(person.id)).account, await service.accounts()], [null, []]);
});

both("lists stay bounded, the least used browsers go first, and actions never push out visits", async ({ clock, service }) => {
  await service.agree(person);
  const daily = newSession(person.id, clock.now);
  await service.visit(daily, visit());
  for (let count = 0; count < MAX_ACTIONS + 5; count += 1) { clock.now += 1; await service.action(person.id, "check"); }
  const before = await service.records(person.id);
  assert.deepEqual([before.visits.length, before.actions.length, before.actions.at(-1).at], [1, MAX_ACTIONS, START + 6]);
  for (let count = 0; count < 60; count += 1) {
    clock.now += VISIT_GAP_MS;
    await service.visit(newSession(person.id, clock.now), visit(computer));
    await service.visit(daily, visit());
  }
  const { visits, actions, signIns } = await service.records(person.id);
  assert.equal(signIns.length, MAX_SIGN_INS);
  assert.ok(signIns.some(({ session }) => session === sessionKey(daily.number)), "the oldest sign-in stays because it is used");
  assert.deepEqual([visits.length, visits[0].at, actions.length], [MAX_VISITS, clock.now, MAX_ACTIONS], "the newest visits stay");
});

both("a browser that has just signed in is not taken for the least used one", async ({ clock, service }) => {
  await service.agree(person);
  const visited = [];
  for (let count = 0; count < MAX_SIGN_INS; count += 1) {
    clock.now += VISIT_GAP_MS;
    visited.push(newSession(person.id, clock.now));
    await service.visit(visited.at(-1), visit(computer));
  }
  // These two only signed in, so they never have a last visit.
  const fresh = [];
  for (let count = 0; count < 2; count += 1) {
    clock.now += VISIT_GAP_MS;
    fresh.push(newSession(person.id, clock.now));
    await service.signIn(fresh.at(-1), person, { device: phone });
  }
  const listed = (await service.records(person.id)).signIns.map(({ session }) => session);
  assert.equal(listed.length, MAX_SIGN_INS);
  for (const ticket of [...fresh, ...visited.slice(2)]) assert.ok(listed.includes(sessionKey(ticket.number)));
});

both("when all places are taken a new person is refused, and nobody who agreed is removed", async ({ clock, service }) => {
  for (let id = 1; id <= MAX_ACCOUNTS; id += 1) assert.equal(await service.agree({ id }), "saving");
  assert.deepEqual([await service.isFull(), await service.agree({ id: 9_999 })], [true, "full"]);
  assert.equal(await service.agree({ id: 1 }), "saving", "somebody who has a place keeps it");
  assert.equal((await service.accounts()).length, MAX_ACCOUNTS);
  await service.end(1);
  assert.equal(await service.agree({ id: 9_999 }), "full", "a deleted account takes up its place until it is erased");
  assert.deepEqual([await service.erase(service.keyOf(1)), await service.isFull()], [true, false]);
  assert.equal(await service.agree({ id: 9_999 }), "saving");
  clock.now += ACCOUNT_MS;
  assert.equal(await service.agree({ id: 1 }), "saving", "a place is free again after a year");
});

both("agreeing again keeps the first time and a known name", async ({ clock, service }) => {
  await service.agree(person);
  clock.now += DAY;
  await service.agree({ id: person.id });
  const { account } = await service.records(person.id);
  assert.deepEqual(account, { person, agreed: START, current: true, saving: true, since: START, lastSeen: START + DAY });
  await service.agree({ id: person.id, name: "New name" });
  assert.deepEqual((await service.records(person.id)).account.person, { id: person.id, name: "New name" });
});

both("a deleted account stays readable for 30 days and nothing new comes into it", async ({ clock, store, service }) => {
  const here = newSession(person.id, clock.now), there = newSession(person.id, clock.now);
  await service.agree(person);
  await service.agree({ id: 5, name: "Somebody else" });
  await service.visit(here, visit());
  clock.now += DAY;
  await service.visit(there, visit(computer));
  await service.removeSignIns(person.id, [sessionKey(there.number)]);
  assert.deepEqual((await service.records(person.id)).signIns.map(found => found.session), [sessionKey(here.number)]);

  clock.now += DAY;
  await service.end(person.id);
  const { account, deleted, visits, signIns } = await service.records(person.id);
  assert.deepEqual([account, deleted, visits.length, signIns], [null, { person, at: START + 2 * DAY, since: START, lastSeen: START + DAY }, 2, []]);
  assert.equal(erasedAt(deleted), START + 32 * DAY);
  assert.deepEqual((await service.accounts()).map(({ account, deleted }) => [account?.person.name, deleted?.person.name]), [[undefined, "Dilnoza"], ["Somebody else", undefined]], "whoever was seen last comes first");
  const late = await Promise.all([service.visit(here, visit()), service.signIn(here, person, { device: phone }), service.action(person.id, "check"), service.action(person.id, "bot-check")]);
  assert.deepEqual(late, Array(4).fill("unknown"), "what is still on its way brings nothing back");
  // Asking twice does not start the 30 days again.
  clock.now += DAY;
  await service.end(person.id);
  assert.equal((await service.records(person.id)).deleted.at, START + 2 * DAY);

  clock.now = START + ENTRY_MS;
  assert.equal((await service.records(person.id)).visits.length, 1, "an entry ends 30 days after it was made, not after the deletion");
  clock.now = START + 32 * DAY - 1;
  assert.notEqual((await service.records(person.id)).deleted, null);
  clock.now += 1;
  assert.deepEqual(await service.records(person.id), NOTHING);
  const { rows, deleted: gone, last } = await store.all(), key = service.keyOf(person.id);
  assert.deepEqual([key in rows, key in gone, key in last, (await store.read(key)).log], [false, false, false, {}]);
  assert.equal((await service.accounts()).length, 1);
});

both("coming back without a new tick renews an agreement, but never makes one", async ({ clock, service }) => {
  assert.equal(await service.agree(person, true), "none");
  assert.deepEqual(await service.accounts(), []);
  await service.agree(person);
  clock.now += DAY;
  assert.equal(await service.agree({ ...person, name: "New name" }, true), "saving");
  const { account } = await service.records(person.id);
  assert.deepEqual([account.agreed, account.lastSeen, account.person.name], [START, START + DAY, "New name"]);
  await service.end(person.id);
  assert.equal(await service.agree(person, true), "none", "not after it was taken back either");
  assert.equal((await service.records(person.id)).account, null);
});

both("somebody who comes back has a new account, and erasing the old one leaves the new one alone", async ({ clock, service }) => {
  const key = service.keyOf(person.id);
  await service.agree(person);
  await service.visit(newSession(person.id, clock.now), visit());
  await service.action(person.id, "check");
  clock.now += DAY;
  await service.end(person.id);
  assert.equal(await service.agree({ id: person.id, name: "Dilnoza again" }), "saving", "saving is on again, whatever the old account had chosen");
  const ticket = newSession(person.id, clock.now);
  clock.now += 1;
  await service.visit(ticket, visit(computer, "/chat"));
  const { account, deleted, visits } = await service.records(person.id);
  assert.deepEqual([account.since, account.agreed, account.person.name, deleted.person.name, visits.map(({ at }) => at < account.since)], [START + DAY, START + DAY, "Dilnoza again", "Dilnoza", [false, true]]);
  assert.deepEqual((await service.accounts()).map(entry => [entry.key, entry.account.person.name, entry.deleted.person.name]), [[key, "Dilnoza again", "Dilnoza"]]);

  assert.equal(await service.erase(key), true);
  const left = await service.records(person.id);
  assert.deepEqual([left.account.person.name, left.deleted, left.visits.map(({ page }) => page), left.actions, left.signIns.length], ["Dilnoza again", null, ["/chat"], [], 1]);
  assert.equal(await service.erase(key), false);
  assert.equal((await service.records(person.id)).visits.length, 1, "erasing what is not deleted touches nothing");
  // Without a new account everything goes.
  await service.end(person.id);
  assert.equal(await service.erase(key), true);
  assert.deepEqual([await service.records(person.id), await service.accounts()], [NOTHING, []]);
});

test("the database sees times and counts, but no name, ID, address or kind of action", async t => {
  const { clock, service, database } = STORES["in the database"](t);
  const ticket = newSession(person.id, clock.now), account = service.keyOf(person.id);
  assert.match(account, /^[A-Za-z0-9_-]{43}$/u);
  const seen = [], send = globalThis.fetch;
  globalThis.fetch = (url, init) => { seen.push(init.body); return send(url, init); };
  await service.agree(person);
  await service.visit(ticket, visit());
  await service.action(person.id, "check");
  await service.signIn(ticket, person, { place, device: phone });
  await service.end(person.id);
  assert.deepEqual(database.commands.filter(([name]) => name === "EVAL").map(([, script]) => script), [
    "rufact-activity-agree-v2", ...Array(3).fill("rufact-activity-record-v2"), "rufact-activity-end-v1",
  ]);
  const text = JSON.stringify([seen.map(body => JSON.parse(body).map(([, , ...rest]) => rest)), [...database.data]]);
  for (const plain of [String(person.id), "Dilnoza", "dilnoza", "203.0.113", "Tashkent", "Chrome", "check", "sign-in", ticket.number]) assert.ok(!text.includes(plain), plain);
  const entry = Object.keys(database.data.get(`site:people:log:${account}`).value);
  assert.ok(entry.every(field => /^[va][0-9a-z]{9}[A-Za-z0-9_-]{8}$/u.test(field)));
});

test("a value that the database keeps without an end is an error, so nothing stays for good", async t => {
  const { clock, service } = STORES["in the database"](t);
  t.mock.method(globalThis, "fetch", async () => Response.json([{ result: -1 }]));
  const ticket = newSession(person.id, clock.now);
  for (const work of [() => service.agree(person), () => service.visit(ticket, visit()), () => service.action(person.id, "check"), () => service.end(person.id)]) await assert.rejects(work(), /no end/u);
});

test("a value moved to another account, or changed, does not open", async () => {
  const { store, service, clock } = STORES["in memory"]();
  await service.agree(person);
  await service.agree({ id: 5 });
  await service.visit(newSession(person.id, clock.now), visit());
  const mine = await store.read(service.keyOf(person.id)), theirs = await store.read(service.keyOf(5));
  const swapped = { ...store, read: async () => ({ row: theirs.row, deleted: { ...theirs.row, at: START }, log: Object.fromEntries(Object.entries(mine.log).map(([field, value]) => [field, `${value.slice(0, -4)}AAAA`])) }) };
  assert.deepEqual(await serviceAt(clock, swapped).service.records(person.id), NOTHING);
});

test("only the site's own addresses are kept", () => {
  assert.equal(visitedPage("/chat"), "/chat");
  for (const value of ["/admin", "/chat?q=text", "https://elsewhere.example", "", null, undefined, 5, ["/"]]) assert.equal(visitedPage(value), "other");
});

test("the database store reads, lists and removes with one request each, and skips what it cannot read", async () => {
  const calls = [];
  const batch = name => {
    const queue = [];
    const step = command => (...args) => { queue.push([command, ...args]); return chain; };
    const chain = { hget: step("hget"), hgetall: step("hgetall"), hdel: step("hdel"), del: step("del"), exec: async () => { calls.push([name, ...queue]); return answers.shift(); } };
    return chain;
  };
  const answers = [["2|10|5|20|sealed|with|bars", "30|2-|10|5|20|gone", { v1: "x", s2: 12 }], [null, null, null], [null, null, null],
    [{ me: "2|10|5|20|sealed|with|bars", broken: "2|10", number: 5 }, { other: "30|2|10|5|20|gone", broken: "30" }, { me: "place" }], [], [], []];
  const redis = { pipeline: () => batch("pipeline"), multi: () => batch("multi"), hdel: async (...call) => { calls.push(["hdel", ...call]); } };
  const store = createRedisActivityStore(redis, "site");
  const row = { version: "2", agreed: 10, since: 5, lastSeen: 20, person: "sealed|with|bars" }, gone = { at: 30, version: "2", agreed: 10, since: 5, lastSeen: 20, person: "gone" };
  assert.deepEqual(await store.read("me"), { row, deleted: { ...gone, version: "2-" }, log: { v1: "x", s2: "12" } }, "the client turns digits into numbers");
  assert.deepEqual(await store.read("nobody"), { row: null, deleted: null, log: {} });
  assert.deepEqual(await store.all(), { rows: {}, deleted: {}, last: {} });
  assert.deepEqual(await store.all(), { rows: { me: row }, deleted: { other: gone }, last: { me: "place" } });
  await store.removeSignIns("me", ["a", "b"]);
  await store.removeSignIns("me", []);
  await store.erase("me", null);
  await store.erase("me", ["v1", "a2"]);
  await store.erase("me", []);
  const [accounts, deleted, last, log] = ["accounts", "deleted", "last", "log:me"].map(name => `site:people:${name}`);
  const list = ["pipeline", ["hgetall", accounts], ["hgetall", deleted], ["hgetall", last]];
  assert.deepEqual(calls, [
    ["pipeline", ["hget", accounts, "me"], ["hget", deleted, "me"], ["hgetall", log]],
    ["pipeline", ["hget", accounts, "nobody"], ["hget", deleted, "nobody"], ["hgetall", "site:people:log:nobody"]],
    list, list,
    ["hdel", log, "sa", "sb"],
    ["multi", ["hdel", deleted, "me"], ["del", log], ["hdel", last, "me"]],
    ["multi", ["hdel", deleted, "me"], ["hdel", log, "v1", "a2"]],
    ["multi", ["hdel", deleted, "me"]],
  ]);
});
