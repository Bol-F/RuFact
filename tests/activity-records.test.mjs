import assert from "node:assert/strict";
import test from "node:test";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { newSession } from "#src/modules/account/server/session.ts";
import { createActivityService } from "#src/modules/activity/application/activity-service.ts";
import {
  ACCOUNT_DAYS, ACCOUNT_MS, ENTRY_DAYS, ENTRY_MS, MAX_ACCOUNTS, MAX_ACTIONS, MAX_SIGN_INS, MAX_VISITS, NOTICE_VERSION, VISIT_GAP_MS, visitedPage,
} from "#src/modules/activity/domain/activity.ts";
import { createMemoryActivityStore, createRedisActivityStore } from "#src/modules/activity/infrastructure/activity-store.ts";

const secret = "test-only-session-secret-with-32-bytes!!";
const START = 1_800_000_000_000, MINUTE = 60_000, DAY = 86_400_000;
const phone = { kind: "phone", browser: "Chrome 143", system: "Android" }, computer = { kind: "computer", browser: "Firefox 146", system: "Windows" };
const person = { id: 777_123_456, name: "Dilnoza", username: "dilnoza" };
const visit = (device = phone, page = "/") => ({ place: { ip: "203.0.113.7", country: "UZ", city: "Tashkent" }, device, locale: "ru", page });

function serviceAt(clock = { now: START }, store = createMemoryActivityStore(() => clock.now)) {
  return { clock, store, service: createActivityService({ store, secret, now: () => clock.now }) };
}

test("nothing is recorded about somebody who did not agree, or not to the current notice", async () => {
  const { clock, store, service } = serviceAt();
  const ticket = newSession(person.id, clock.now);
  assert.deepEqual(await Promise.all([service.visit(ticket, visit()), service.signIn(ticket, person, phone), service.action(person.id, "check")]), ["unknown", "unknown", "unknown"]);
  assert.deepEqual(await service.records(person.id), { account: null, visits: [], actions: [], signIns: [] });
  assert.deepEqual(await service.accounts(), []);

  // Somebody who agreed to an earlier notice: recording stops, but the person still finds everything.
  await service.agree(person);
  await service.visit(ticket, visit());
  const account = service.keyOf(person.id);
  const { row } = await store.read(account);
  const outdated = { ...store, read: async key => ({ ...await store.read(key), row: { ...row, version: String(NOTICE_VERSION - 1) } }) };
  const records = await serviceAt(clock, outdated).service.records(person.id);
  assert.equal(records.account.current, false);
  assert.equal(records.visits.length, 1);
});

test("a person's visits, actions and browsers come back, newest first, and belong to nobody else", async () => {
  const { clock, service } = serviceAt();
  const here = newSession(person.id, clock.now), there = newSession(person.id, clock.now);
  assert.equal(await service.agree(person), true);
  assert.equal(await service.visit(here, visit()), "stored");
  clock.now += MINUTE;
  assert.equal(await service.action(person.id, "check"), "stored");
  assert.equal(await service.signIn(there, { ...person, name: "Dilnoza K." }, computer), "stored");
  clock.now += 2_000;
  assert.equal(await service.visit(there, visit(computer, "/account")), "stored", "the first visit of a new browser is never lost to the sign-in just before");
  const { account, visits, actions, signIns } = await service.records(person.id);
  assert.deepEqual(account, { person: { ...person, name: "Dilnoza K." }, agreed: START, current: true, since: START, lastVisit: clock.now });
  assert.deepEqual(visits, [{ at: clock.now, ...visit(computer, "/account") }, { at: START, ...visit() }]);
  assert.deepEqual(actions, [{ at: START + MINUTE, kind: "sign-in" }, { at: START + MINUTE, kind: "check" }].sort((a, b) => actions.findIndex(x => x.kind === a.kind) - actions.findIndex(x => x.kind === b.kind)));
  assert.deepEqual(signIns, [
    { session: sessionKey(there.number), started: START, lastVisit: clock.now, device: computer },
    { session: sessionKey(here.number), started: START, lastVisit: START, device: phone },
  ]);
  assert.deepEqual((await service.records(person.id + 1)).visits, []);
  assert.deepEqual((await service.accounts()).map(found => [found.key, found.person.name]), [[service.keyOf(person.id), "Dilnoza K."]]);
});

test("one visit lasts until half an hour without it, for each browser by itself", async () => {
  const { clock, service } = serviceAt();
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

test("everything ends by itself: entries after 30 days, browsers and the account a year after the last visit", async () => {
  assert.deepEqual([ENTRY_MS / DAY, ACCOUNT_MS / DAY], [ENTRY_DAYS, ACCOUNT_DAYS]);
  const { clock, service } = serviceAt();
  const ticket = newSession(person.id, clock.now);
  await service.agree(person);
  await service.visit(ticket, visit());
  await service.action(person.id, "check");
  clock.now = START + ENTRY_MS - 1;
  assert.deepEqual((({ visits, actions }) => [visits.length, actions.length])(await service.records(person.id)), [1, 1]);
  clock.now += 1;
  const month = await service.records(person.id);
  assert.deepEqual([month.visits, month.actions, month.signIns.length, month.account.person.id], [[], [], 1, person.id]);
  clock.now = START + ACCOUNT_MS - 1;
  await service.action(person.id, "bot-check");
  clock.now += 1;
  assert.deepEqual((await service.records(person.id)).account, null, "using only the bot is not a visit, so the year goes on");
  assert.deepEqual((await service.records(person.id)).signIns, []);
  assert.deepEqual(await service.accounts(), []);
});

test("lists stay bounded, the least used browsers go first, and actions never push out visits", async () => {
  const { clock, service } = serviceAt();
  await service.agree(person);
  const daily = newSession(person.id, clock.now);
  await service.visit(daily, visit());
  for (let count = 0; count < MAX_ACTIONS + 5; count += 1) { clock.now += 1; await service.action(person.id, "check"); }
  const before = await service.records(person.id);
  assert.deepEqual([before.visits.length, before.actions.length, before.actions.at(-1).at], [1, MAX_ACTIONS, START + 6]);
  for (let count = 0; count < MAX_SIGN_INS + 5; count += 1) {
    clock.now += VISIT_GAP_MS;
    await service.visit(newSession(person.id, clock.now), visit(computer));
    await service.visit(daily, visit());
  }
  const { visits, signIns } = await service.records(person.id);
  assert.equal(signIns.length, MAX_SIGN_INS);
  assert.ok(signIns.some(({ session }) => session === sessionKey(daily.number)), "the oldest sign-in stays because it is used");
  assert.ok(visits.length <= MAX_VISITS);
});

test("a browser that has just signed in is not taken for the least used one", async () => {
  const { clock, service } = serviceAt();
  await service.agree(person);
  const visited = [];
  for (let count = 0; count < MAX_SIGN_INS; count += 1) {
    clock.now += VISIT_GAP_MS;
    visited.push(newSession(person.id, clock.now));
    await service.visit(visited.at(-1), visit(computer));
  }
  // Nobody has allowed visits to be recorded in these two, so they never have a last visit.
  const fresh = [];
  for (let count = 0; count < 2; count += 1) {
    clock.now += VISIT_GAP_MS;
    fresh.push(newSession(person.id, clock.now));
    await service.signIn(fresh.at(-1), person, phone);
  }
  const listed = (await service.records(person.id)).signIns.map(({ session }) => session);
  assert.equal(listed.length, MAX_SIGN_INS);
  for (const ticket of [...fresh, ...visited.slice(2)]) assert.ok(listed.includes(sessionKey(ticket.number)));
});

test("when all places are taken a new person is refused, and nobody who agreed is removed", async () => {
  const { clock, service } = serviceAt();
  for (let id = 1; id <= MAX_ACCOUNTS; id += 1) assert.equal(await service.agree({ id }), true);
  assert.equal(await service.agree({ id: 9_999 }), false);
  assert.equal(await service.agree({ id: 1 }), true, "somebody who has a place keeps it");
  assert.equal((await service.accounts()).length, MAX_ACCOUNTS);
  clock.now += ACCOUNT_MS;
  await service.accounts();
  assert.equal(await service.agree({ id: 9_999 }), true, "a place is free again after a year");
});

test("agreeing again keeps the first time and a known name", async () => {
  const { clock, service } = serviceAt();
  await service.agree(person);
  clock.now += DAY;
  await service.agree({ id: person.id });
  const { account } = await service.records(person.id);
  assert.deepEqual(account, { person, agreed: START, current: true, since: START, lastVisit: START + DAY });
  await service.agree({ id: person.id, name: "New name" });
  assert.deepEqual((await service.records(person.id)).account.person, { id: person.id, name: "New name" });
});

test("records can be removed one browser at a time or all at once", async () => {
  const { clock, store, service } = serviceAt();
  const here = newSession(person.id, clock.now), there = newSession(person.id, clock.now);
  await service.agree(person);
  await service.agree({ id: 5 });
  await service.visit(here, visit());
  await service.visit(there, visit(computer));
  await service.removeSignIns(person.id, [sessionKey(there.number)]);
  assert.deepEqual((await service.records(person.id)).signIns.map(found => found.session), [sessionKey(here.number)]);
  await service.forget(person.id);
  assert.deepEqual(await service.records(person.id), { account: null, visits: [], actions: [], signIns: [] });
  assert.equal(await service.visit(here, visit()), "unknown", "a visit still on its way brings nothing back");
  assert.deepEqual((await store.read(service.keyOf(person.id))).log, {});
  assert.equal((await service.accounts()).length, 1);
});

test("the database sees times and counts, but no name, ID, address or kind of action", async () => {
  const calls = [];
  let answer = 1;
  const redis = { eval: async (script, keys, args) => { calls.push([script.match(/-- (\S+)/u)[1], keys, args]); return answer; } };
  const { clock, service } = serviceAt({ now: START }, createRedisActivityStore(redis, "site"));
  const ticket = newSession(person.id, clock.now);
  await service.agree(person);
  assert.equal(await service.visit(ticket, visit()), "stored");
  assert.equal(await service.action(person.id, "check"), "stored");
  await service.signIn(ticket, person, phone);
  const account = service.keyOf(person.id);
  assert.match(account, /^[A-Za-z0-9_-]{43}$/u);
  assert.deepEqual(calls.map(([name, keys]) => [name, keys]), [
    ["rufact-activity-agree-v1", ["site:people:accounts"]],
    ...Array(3).fill(["rufact-activity-record-v1", ["site:people:accounts", `site:people:log:${account}`]]),
  ]);
  const text = JSON.stringify(calls);
  for (const secretText of [String(person.id), "Dilnoza", "dilnoza", "203.0.113", "Tashkent", "Chrome", "check", "sign-in", ticket.number]) assert.ok(!text.includes(secretText), secretText);
  assert.deepEqual(calls[0][2].filter((_, index) => index !== 3), [account, "1", START, 1, ACCOUNT_MS, MAX_ACCOUNTS]);
  assert.deepEqual(calls[1][2].slice(8), [ENTRY_MS, ACCOUNT_MS, VISIT_GAP_MS, MAX_VISITS, MAX_ACTIONS, MAX_SIGN_INS]);
  assert.match(calls[1][2][3], /^v[0-9a-z]{9}[A-Za-z0-9_-]{8}$/u);
  assert.deepEqual(calls[2][2].slice(5, 8), ["", "", ""], "an action by itself leaves the browser and the name alone");
  assert.equal(calls[3][2][5], `s${sessionKey(ticket.number)}`);

  for (const [result, meaning] of [[0, "unknown"], [2, "recent"]]) { answer = result; assert.equal(await service.action(person.id, "check"), meaning); }
  assert.equal((answer = 0, await service.agree(person)), false);
  answer = -1;
  await assert.rejects(service.agree(person), /no end/u);
  await assert.rejects(service.visit(ticket, visit()), /no end/u);
});

test("a value moved to another account, or changed, does not open", async () => {
  const { store, service, clock } = serviceAt();
  await service.agree(person);
  await service.agree({ id: 5 });
  await service.visit(newSession(person.id, clock.now), visit());
  const mine = await store.read(service.keyOf(person.id)), theirs = await store.read(service.keyOf(5));
  const swapped = { ...store, read: async () => ({ row: theirs.row, log: Object.fromEntries(Object.entries(mine.log).map(([field, value]) => [field, `${value.slice(0, -4)}AAAA`])) }) };
  assert.deepEqual(await serviceAt(clock, swapped).service.records(person.id), { account: null, visits: [], actions: [], signIns: [] });
});

test("only the site's own addresses are kept", () => {
  assert.equal(visitedPage("/chat"), "/chat");
  for (const value of ["/admin", "/chat?q=text", "https://elsewhere.example", "", null, undefined, 5, ["/"]]) assert.equal(visitedPage(value), "other");
});

test("the Redis store reads, lists and removes with one request each, and skips what it cannot read", async () => {
  const calls = [];
  const batch = name => {
    const queue = [];
    const step = command => (...args) => { queue.push([command, ...args]); return chain; };
    const chain = { hget: step("hget"), hgetall: step("hgetall"), hdel: step("hdel"), del: step("del"), exec: async () => { calls.push([name, ...queue]); return answers.shift(); } };
    return chain;
  };
  const answers = [["1|10|5|20|sealed|with|bars", { "v1": "x", "s2": 12 }], [null, null], []];
  let rows = null;
  const redis = { pipeline: () => batch("pipeline"), multi: () => batch("multi"), hgetall: async key => { calls.push(["hgetall", key]); return rows; }, hdel: async (...call) => { calls.push(["hdel", ...call]); } };
  const store = createRedisActivityStore(redis, "site");
  const row = { version: "1", agreed: 10, since: 5, lastVisit: 20, person: "sealed|with|bars" };
  assert.deepEqual(await store.read("me"), { row, log: { v1: "x", s2: "12" } }, "the client turns digits into numbers");
  assert.deepEqual(await store.read("nobody"), { row: null, log: {} });
  assert.deepEqual(await store.all(), {});
  rows = { me: "1|10|5|20|sealed|with|bars", broken: "1|10", number: 5 };
  assert.deepEqual(await store.all(), { me: row });
  await store.removeSignIns("me", ["a", "b"]);
  await store.removeSignIns("me", []);
  await store.forget("me");
  assert.deepEqual(calls, [
    ["pipeline", ["hget", "site:people:accounts", "me"], ["hgetall", "site:people:log:me"]],
    ["pipeline", ["hget", "site:people:accounts", "nobody"], ["hgetall", "site:people:log:nobody"]],
    ["hgetall", "site:people:accounts"], ["hgetall", "site:people:accounts"],
    ["hdel", "site:people:log:me", "sa", "sb"],
    ["multi", ["hdel", "site:people:accounts", "me"], ["del", "site:people:log:me"]],
  ]);
});
