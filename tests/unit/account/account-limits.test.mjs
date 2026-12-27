import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { CONFIRMED_REQUESTS_PER_SIGN_IN, REQUESTS_PER_DAY } from "#src/modules/account/server/account-limits.ts";
import { issueSession, newSession, SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { MAX_ACTIONS } from "#src/modules/activity/domain/activity.ts";
import { PLANS } from "#src/modules/billing/domain/plans.ts";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";
import { loadFile, loadRoute } from "../../helpers/load-route.mjs";

// The real routes, the real client and a database that counts what Upstash bills: the free plan has 500,000 commands a month.
const secret = "test-only-session-secret-with-32-bytes!!";
Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake", RATE_LIMIT_NAMESPACE: "site",
  SESSION_SECRET: secret, HISTORY_ENABLED: "true", TELEGRAM_BOT_USERNAME: "rufact_test_bot",
  TELEGRAM_BOT_TOKEN: ["123456789", "a_made_up_token_for_counting_only"].join(":"),
  PLANS_ENABLED: "true", SUPPORT_CONTACT_URL: "https://example.com/help", RATE_LIMIT_HASH_SECRET: "test-only-hash-secret-with-32-bytes!!!!", TELEGRAM_WEBHOOK_SECRET: "a".repeat(32), PAID_DAILY_MAX_REQUESTS: "50",
  PRIVACY_OPERATOR: "Example Person", PRIVACY_CONTACT: "privacy@rufact.example", PRIVACY_DATABASE_COUNTRY: "DE",
});
const NOON = Date.parse("2026-12-24T12:00:00Z"), DAY = 86_400_000;
/** A sign-in that Telegram confirmed an hour before noon, like most of them, or some other time ago. The box in front of the site is ticked. */
const signIn = (account, minutesAgo = 60) => `${SESSION_COOKIE}=${issueSession({ ...newSession(account, NOON), started: NOON - minutesAgo * 60_000 }, NOON, secret)}; rufact_agreed=2`;
const PLANS_KEY = "site:plans:15e2b0d3c33891eb:";
const [[READS], [SAVES], [DELETIONS], [PLAN_READS]] = ["history-read", "history-save", "history-delete", "plan"].map(kind => REQUESTS_PER_DAY[kind]);

// The servers keep their memory from test to test, so every test has an account of its own.
let accounts = 5_000_000_000;

/** An account that agreed to the policy yesterday, so everything is recorded and saved, unless the test says otherwise. */
async function start(t, { agreed = true } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const database = createFakeUpstash({ now: () => Date.now() });
  const network = t.mock.method(globalThis, "fetch", database.fetch);
  const account = accounts += 1;
  // One sign-in may use only a part of the day, so a flood comes from two browsers of the account by turns.
  const cookies = [1, 2].map(() => signIn(account));
  let turn = 0;
  const flooding = () => cookies[(turn += 1) % 2];
  // What the site does after an answer still needs the made-up database.
  t.after(() => Promise.all(globalThis.afterAnswers ?? []));
  if (agreed) {
    const { activityService } = await loadFile("src/modules/activity/server/activity.ts");
    t.mock.timers.setTime(NOON - DAY);
    assert.equal(await activityService().agree({ id: account }), "saving");
    t.mock.timers.setTime(NOON);
    database.commands.length = 0;
    network.mock.resetCalls();
  }
  return {
    account, database, network, cookies, flooding,
    /** Runs something and tells what it cost, with the work after the answers. */
    async cost(run) {
      await Promise.all(globalThis.afterAnswers ?? []);
      database.commands.length = 0;
      await run();
      await Promise.all(globalThis.afterAnswers ?? []);
      return database.commands.length;
    },
    async open(address, { server, headers, cookie = cookies[0] } = {}) {
      const { GET } = await loadRoute(address, server);
      return Object.assign(await GET(new Request(`https://site.example/api/${address}`, { headers: { cookie, ...headers } })), { fromPlans: address === "plan" });
    },
    async change(body, { address = "history", cookie = cookies[0], server } = {}) {
      const { POST } = await loadRoute(address, server);
      return POST(new Request(`https://site.example/api/${address}`, {
        method: "POST", headers: { cookie, origin: "https://site.example", host: "site.example", "content-type": "application/json" }, body: JSON.stringify(body),
      }));
    },
  };
}
const save = number => ({ action: "save", kind: "check", id: `aaaaaaaa-${number}`, data: "Toshkent — poytaxt" });
/**
 * True when the limit answered instead of the database. The plans page then still gets its public table, which is the same for
 * everybody, but nothing about the person: not even that there is no plan.
 */
async function refused(answer) {
  if (!answer.fromPlans || answer.status !== 200) return answer.status === 429;
  const { signedIn, current, currentKnown, limits, plans } = await answer.clone().json();
  if (currentKnown) return false;
  assert.deepEqual([signedIn, current, limits, plans.length], [true, null, null, 3]);
  return true;
}
/** How many answers of each status came back. A refused look at the plans counts as 429, see above. */
async function statuses(answers) {
  const found = {};
  for (const answer of await Promise.all(answers)) {
    const status = await refused(answer) ? 429 : answer.status;
    found[status] = (found[status] ?? 0) + 1;
  }
  return found;
}
const times = (count, run) => Array.from({ length: count }, (_, index) => run(index));

test("an ordinary visit costs a few commands and is answered in full", async t => {
  const { account, database, cost, open, change } = await start(t);
  const plan = { plan: "pro", expiresAt: NOON + DAY };
  database.data.set(`${PLANS_KEY}entitlement:${account}`, { value: JSON.stringify(plan), until: Infinity });

  const status = await (await open("plan")).json();
  assert.deepEqual([status.signedIn, status.current, status.limits.dailyChecks], [true, plan, PLANS.pro.dailyChecks]);
  database.commands.length = 0;
  await open("plan");
  assert.deepEqual(database.commands.map(([command]) => command), ["MGET", "INCR", "MGET"], "the plans page");

  assert.equal((await (await open("history")).json()).id, account);
  assert.equal(await cost(() => open("history")), 8, "the history on the account page while it is empty, with a look at the room that is left");
  assert.equal((await change({ action: "enable" })).status, 200);
  assert.equal((await change(save(1))).status, 200);
  assert.equal(await cost(() => change(save(2))), 10, "a check that is saved");
  assert.equal(await cost(() => open("history")), 6, "the history with something in it");
  assert.equal(await cost(() => open("account")), 5, "whether the account agreed, on the account page, with the end of a new counter");
  const visit = () => change({ page: "/", locale: "uz" }, { address: "visit" });
  assert.deepEqual([await cost(visit), await cost(visit)], [11, 5], "a visit, and another page load within half an hour of it");
  assert.deepEqual((await (await open("history")).json()).checks.length, 2);
});

test("the limits leave room for the busiest honest day", async t => {
  const { open, change } = await start(t);
  const kept = 25;
  assert.equal((await change({ action: "enable" })).status, 200);
  const checks = PLANS.ultra.dailyChecks;
  assert.deepEqual(await statuses(times(checks, index => change(save(index)))), { 200: checks });
  // Room also for a page that loads the list again after each item that is deleted, as it used to.
  assert.deepEqual(await statuses(times(kept, index => change({ action: "remove", kind: "check", id: save(index).id }))), { 200: kept });
  assert.deepEqual(await statuses(times(kept + 50, () => open("history"))), { 200: kept + 50 });
  assert.deepEqual(await statuses(times(50, () => open("plan"))), { 200: 50 });
});

for (const [name, address, limit, most] of [
  // Whether the sign-ins were ended and the count of the day are a few questions for all of them together. Each request that
  // is let in then reads the plan.
  ["the plans page", "plan", PLAN_READS, PLAN_READS + 8],
  // The same with the account's line, the room that is left and the avatar, which is a script. A new account is given one first,
  // which costs two commands more.
  ["the history", "history", READS, 6 * READS + 2 + 8],
  // The same with two reads: the account's line and that of a deleted account. What was recorded is not read at all.
  ["the account page", "account", REQUESTS_PER_DAY["account-read"][0], 2 * REQUESTS_PER_DAY["account-read"][0] + 8],
]) {
  test(`a flood of ${name} stops at the daily limit and then costs nothing`, async t => {
    const { cost, open, change, flooding } = await start(t);
    let answers;
    assert.ok(await cost(async () => { answers = await statuses(times(3_000, () => open(address, { cookie: flooding() }))); }) <= most, "all at once");
    assert.deepEqual(answers, { 200: limit, 429: 3_000 - limit });
    assert.equal(await cost(async () => { for (let count = 0; count < 500; count += 1) assert.ok(await refused(await open(address, { cookie: flooding() }))); }), 0, "one after another");

    // Another server has not met the account yet: it asks once about the sign-in and once for the count, and remembers both.
    assert.equal(await cost(async () => { for (let count = 0; count < 500; count += 1) assert.ok(await refused(await open(address, { server: "second", cookie: flooding() }))); }), 2);
    assert.ok(await cost(() => statuses(times(3_000, () => open(address, { server: "third", cookie: flooding() })))) <= 6, "even all at once");

    // Each address has its own count, so the rest of the account still works.
    assert.deepEqual(await statuses([open(address === "plan" ? "history" : "plan")]), { 200: 1 });
    assert.equal((await change({ action: "enable" })).status, 200);

    t.mock.timers.setTime(Date.parse("2026-12-24T23:59:59.999Z"));
    assert.ok(await refused(await open(address)));
    t.mock.timers.setTime(Date.parse("2026-12-25T00:00:00Z"));
    assert.deepEqual(await statuses([open(address)]), { 200: 1 }, "a new day begins at midnight UTC");
  });
}

test("a flood of saves stops at the daily limit, and the account can still be opened and emptied", async t => {
  const { cost, open, change, flooding } = await start(t);
  await change({ action: "enable" });
  let answers;
  // Saving is the dearest change: eleven commands, once the oldest item has to make room.
  assert.ok(await cost(async () => { answers = await statuses(times(3_000, index => change(save(index)))); }) <= 11 * SAVES);
  assert.deepEqual(answers, { 200: SAVES - 1, 429: 3_000 - SAVES + 1 });
  assert.equal(await cost(() => change({ action: "made-up" })), 0, "what is no known action counts as a save");
  assert.equal((await (await open("history")).json()).checks.length, 20);
  assert.equal((await change({ action: "disable" })).status, 200);
  assert.equal((await (await open("history")).json()).saving, "off");

  answers = await statuses(times(3_000, () => change({ action: "remove", kind: "check", id: save(1).id }, { cookie: flooding() })));
  assert.deepEqual(answers, { 200: DELETIONS - 1, 429: 3_000 - DELETIONS + 1 });
});

test("a flood of the plans page leaves the paid checks alone", async t => {
  const { account, database, open, flooding } = await start(t);
  const plan = { plan: "ultra", expiresAt: NOON + DAY };
  database.data.set(`${PLANS_KEY}entitlement:${account}`, { value: JSON.stringify(plan), until: Infinity });
  await statuses(times(PLAN_READS + 1, () => open("plan", { cookie: flooding() })));
  assert.ok(await refused(await open("plan")));
  const { gateSourceCheck } = await import("#src/modules/billing/server/plan-gate.ts");
  const check = await gateSourceCheck({ userId: account, freeIdentifier: null, fallback: () => assert.fail("counted as a free check") });
  assert.deepEqual([check.allowed, check.paid, check.limit], [true, true, PLANS.ultra.dailyChecks]);
});

test("both pages go on working while the database is silent", async t => {
  const { network, database, open, change } = await start(t);
  network.mock.mockImplementation(async () => { throw new Error("no answer"); });
  const status = await open("plan");
  assert.equal(status.status, 200);
  // Nothing more is asked after that, or the visitor would wait again and again. The client itself repeats a lost command once.
  assert.ok(network.mock.calls.every(call => /"mget"/u.test(call.arguments[1].body) && !/"(?:incr|get)"/u.test(call.arguments[1].body)));
  const table = await status.json();
  assert.deepEqual([table.plans.length, table.signedIn, table.current, table.currentKnown], [3, true, null, false]);
  // Also when only the last question, the one about the plan, gets no answer.
  network.mock.mockImplementation(async (url, init) => { if (init.body.includes("entitlement:")) throw new Error("no answer"); return database.fetch(url, init); });
  const unknown = await (await open("plan")).json();
  assert.deepEqual([unknown.plans.length, unknown.signedIn, unknown.current, unknown.currentKnown, unknown.limits], [3, true, null, false, null]);
  network.mock.mockImplementation(async () => { throw new Error("no answer"); });
  // The account page shows its message and stays open, as before.
  assert.equal((await open("history")).status, 503);
  assert.equal((await change({ action: "enable" })).status, 503);

  network.mock.mockImplementation(database.fetch);
  assert.deepEqual(await statuses([open("plan"), open("history")]), { 200: 2 });
  assert.equal((await change({ action: "enable" })).status, 200);

  // Only the end of the counter fails: no reason to refuse anybody.
  t.mock.timers.setTime(NOON + DAY);
  network.mock.mockImplementation(async (url, init) => {
    if (init.body.includes('"expire"')) throw new Error("no answer");
    return database.fetch(url, init);
  });
  assert.equal((await open("history")).status, 200);
});

test("answers that come too late do not lift the limit", async t => {
  const { network, database, open, flooding } = await start(t);
  // The command has run, but the site hears nothing. Asking again and again must not count again and again.
  network.mock.mockImplementation(async (url, init) => { await database.fetch(url, init); throw new Error("too late"); });
  for (let round = 0; round < 4; round += 1) await statuses(times(300, () => open("plan", { cookie: flooding() })));
  for (let count = 0; count < 3 * PLAN_READS; count += 1) await open("plan", { cookie: flooding(), server: "one by one" });
  // The client itself sends a command that failed a second time.
  assert.ok(database.commands.length <= 2 * PLAN_READS + 16, `${database.commands.length} commands`);
});

test("a refusal that arrives after midnight does not count for the new day", async t => {
  const { network, database, open, flooding } = await start(t);
  await statuses(times(PLAN_READS, () => open("plan", { cookie: flooding() })));
  t.mock.timers.setTime(Date.parse("2026-12-24T23:59:59.999Z"));
  let answer;
  const waiting = new Promise(resolve => { answer = resolve; });
  network.mock.mockImplementation(async (url, init) => { const found = await database.fetch(url, init); if (init.body.includes('"incr"')) await waiting; return found; });
  const late = open("plan", { server: "fourth" });
  for (let round = 0; database.commands.at(-1)[0] !== "INCR"; round += 1) {
    assert.ok(round < 10_000, "the question never came");
    await new Promise(resolve => setImmediate(resolve));
  }
  network.mock.mockImplementation(database.fetch);
  t.mock.timers.setTime(Date.parse("2026-12-25T00:00:00Z"));
  assert.deepEqual(await statuses([open("plan", { server: "fourth" })]), { 200: 1 });
  answer();
  assert.ok(await refused(await late));
  assert.deepEqual(await statuses([open("plan", { server: "fourth" })]), { 200: 1 });
});

test("another site cannot use up a visitor's day, and a visitor without an account costs nothing", async t => {
  const { cost, open } = await start(t);
  assert.equal(await cost(async () => {
    for (const address of ["plan", "history", "account"]) {
      for (const site of ["cross-site", "same-site"]) assert.equal((await open(address, { headers: { "sec-fetch-site": site } })).status, 403);
      assert.equal((await open(address, { headers: { accept: "text/html,*/*;q=0.8" } })).status, 403, "opened as a page in an older browser");
      assert.equal((await open(address, { headers: { cookie: "" } })).status, 200);
      assert.equal((await open(address, { headers: { cookie: `${SESSION_COOKIE}=v1.42.99999999999.made-up` } })).status, 200);
    }
  }), 0);
  for (const address of ["plan", "history", "account"]) {
    assert.deepEqual(await statuses([open(address, { headers: { "sec-fetch-site": "same-origin", accept: "*/*" } })]), { 200: 1 });
    assert.deepEqual(await statuses([open(address, { headers: { "sec-fetch-site": "none", accept: "text/html" } })]), { 200: 1 });
    assert.deepEqual(await statuses([open(address, { headers: { accept: "*/*" } })]), { 200: 1 }, "our own page in an older browser");
  }
});

test("the counters name the account only by a keyed hash, one for each address, and end by themselves", async t => {
  const { account, database, open, change } = await start(t);
  assert.deepEqual(await statuses([await open("plan"), await open("history"), await change({ action: "enable" }), await change({ action: "disable" })]), { 200: 4 });
  const counters = database.commands.filter(([command]) => command === "INCR").map(([, key]) => key);
  assert.equal(counters.length, 4);
  assert.match(counters[0], /^site:requests:plan:[\w-]{43}:2026-12-24$/u);
  assert.match(counters[1], /^site:requests:history-read:[\w-]{43}:2026-12-24$/u);
  assert.match(counters[2], /^site:requests:history-save:[\w-]{43}:2026-12-24$/u);
  assert.match(counters[3], /^site:requests:history-delete:[\w-]{43}:2026-12-24$/u);
  for (const key of counters) {
    assert.ok(!key.includes(String(account)));
    assert.equal(database.data.get(key).until, NOON + 2 * DAY);
  }
});

/** Checks, which need no sign-in. The limit per minute is a script of its own library: here it always lets in, so only the day can refuse. */
async function startChecks(t) {
  const started = await start(t, { agreed: false }), { database, network } = started;
  const everyMinute = async (url, init) => {
    const commands = JSON.parse(init.body);
    return commands[0][0] === "evalsha" ? Response.json(commands.map(() => ({ result: [5, 10] }))) : database.fetch(url, init);
  };
  network.mock.mockImplementation(everyMinute);
  const ask = async (address, { server, cookie, kind = "analyze" } = {}) => {
    const { limitVisitor } = await loadFile("src/modules/account/server/visitor-limits.ts", server);
    return limitVisitor(new Request("https://site.example/api/analyze", { method: "POST", headers: { "x-forwarded-for": address, ...(cookie && { cookie }) } }), kind);
  };
  return { ...started, everyMinute, ask, letIn: async (count, ...how) => (await Promise.all(times(count, () => ask(...how)))).filter(({ allowed }) => allowed).length };
}

test("a flood from one address stops for the day, and whoever is signed in there has a day of their own", async t => {
  const { account, database, cost, ask, letIn, cookies: [cookie] } = await startChecks(t);
  assert.ok(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9"), 200)) <= 201);
  assert.equal(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9"), 0)), 0, "a refusal costs nothing");
  assert.equal(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9", { server: "second" }), 0)), 1, "a new server asks once");
  const refused = await ask("203.0.113.9");
  assert.deepEqual([refused.configured, refused.reset], [true, Date.parse("2026-12-25T00:00:00Z")]);

  assert.equal((await ask("203.0.113.10")).allowed, true, "another address");
  // Whether the sign-in was ended and the count of the day: a few questions, however many come at once.
  assert.ok(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9", { cookie }), 200, "signed in behind the used-up address")) <= 5);
  assert.equal(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9", { cookie }), 0)), 0);
  assert.ok(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9", { cookie, server: "second" }), 0)) <= 4, "on every other server too");
  // The account's day goes along to another address. There it counts like somebody without a sign-in, and gets nothing beyond that.
  const over = await ask("203.0.113.11", { cookie });
  assert.deepEqual([over.allowed, over.account], [true, null]);
  assert.equal(await letIn(1_000, "203.0.113.11", { cookie }), 199);
  assert.equal(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.11", { cookie }), 0)), 0);
  const both = await ask("203.0.113.11", { cookie });
  assert.deepEqual([both.allowed, both.limit, both.reset, both.account], [false, 200, Date.parse("2026-12-25T00:00:00Z"), null]);
  assert.equal((await ask("203.0.113.9", { cookie: `${SESSION_COOKIE}=v1.42.99999999999.made-up` })).allowed, false, "a made-up sign-in is none");
  const keys = [...database.data.keys()];
  assert.ok(keys.length === 4 && keys.every(key => !key.includes("203.0.113") && !key.includes(String(account))), "only hashes are stored");
  t.mock.timers.setTime(NOON + DAY);
  assert.equal((await ask("203.0.113.9")).allowed, true, "a new day");
  assert.deepEqual([(await ask("203.0.113.9", { cookie })).allowed, (await ask("203.0.113.9", { cookie })).account], [true, account]);
});

test("uploads have a day of their own, and a signed-in visitor keeps to the limit of a minute as well", async t => {
  const { network, everyMinute, ask, letIn, cookies: [cookie] } = await startChecks(t);
  assert.equal(await letIn(1_000, "203.0.113.30", { kind: "extract" }), 150);
  assert.equal(await letIn(1_000, "203.0.113.30", { kind: "extract", cookie }), 150);
  assert.equal(await letIn(1_000, "203.0.113.30", { kind: "extract", cookie }), 0);
  assert.equal((await ask("203.0.113.30", { cookie })).allowed, true, "checks are counted apart");
  network.mock.mockImplementation(async (url, init) => init.body.startsWith('[["evalsha"') ? Response.json([{ result: [-1, 10] }]) : everyMinute(url, init));
  const refused = await ask("203.0.113.31", { cookie });
  assert.deepEqual([refused.allowed, refused.configured, refused.reset <= NOON + 2 * 60_000], [false, true, true]);
});

test("a sign-in that was ended takes nothing from the account's checks: they belong to the address", async t => {
  const { account, database, network, everyMinute, ask, letIn, cookies: [owner, ended] } = await startChecks(t);
  database.data.set(`site:ended:${sessionKey(ended.split(".")[4])}`, { value: "1", until: Infinity });
  // All at once, while the server has not heard of the ending yet.
  const answers = await Promise.all(times(150, () => ask("203.0.113.20", { cookie: ended })));
  assert.ok(answers.every(({ allowed, account: found }) => allowed && found === null));
  assert.equal(await letIn(1_000, "203.0.113.20", { cookie: ended }), 50, "the rest of the address's day");
  assert.equal(await letIn(1_000, "203.0.113.20", { cookie: owner }), 200, "the owner's day is whole");
  // Now that day is used up, which this server knows. It must still see that the other cookie has nothing to do with it.
  const elsewhere = await ask("203.0.113.21", { cookie: ended });
  assert.deepEqual([elsewhere.allowed, elsewhere.account], [true, null]);

  // When nobody can say whether the sign-in still counts, the request belongs to the address as well.
  network.mock.mockImplementation(async (url, init) => { if (init.body.includes('"mget"')) throw new Error("no answer"); return everyMinute(url, init); });
  const unknown = await ask("203.0.113.22", { cookie: signIn(account), server: "second" });
  assert.deepEqual([unknown.allowed, unknown.configured, unknown.account], [true, true, null]);
});

test("a copied cookie that uses up the account's checks does not keep the owner from checking", async t => {
  const { account, ask, letIn, change, cookies: [stolen] } = await startChecks(t);
  assert.equal(await letIn(1_000, "203.0.113.40", { cookie: stolen }), 400, "the day of the account and that of the thief's address");
  const own = signIn(account, 1);
  for (const server of ["first", "second"]) {
    const answer = await ask("203.0.113.41", { cookie: own, server });
    assert.deepEqual([answer.allowed, answer.account], [true, null]);
  }
  assert.equal((await change({ action: "end-others", id: account }, { address: "account", cookie: own })).status, 200);
  assert.equal((await ask("203.0.113.41", { cookie: own })).allowed, true);
});

test("a burst of sign-outs, or one with many sign-ins of an account, costs a server a few commands", async t => {
  const { account, network, database, cost, open, change, cookies: [cookie] } = await start(t, { agreed: false });
  const leave = (cookie, server) => change({}, { address: "auth/logout", cookie, server });
  for (const server of ["first", "second"]) {
    assert.ok(await cost(async () => assert.deepEqual(await statuses(times(2_000, () => leave(cookie, server))), { 200: 2_000 })) <= 4, server);
    assert.equal(await cost(() => statuses(times(500, () => leave(cookie, server)))), 0);
    assert.equal((await (await open("plan", { cookie, server })).json()).signedIn, false);
  }

  const many = times(60, () => signIn(account)), flood = server => statuses(times(3_000, index => open("plan", { cookie: many[index % many.length], server })));
  assert.ok(await cost(async () => assert.deepEqual(await flood("first"), { 200: PLAN_READS, 429: 3_000 - PLAN_READS })) <= PLAN_READS + 8);
  assert.ok(await cost(async () => assert.deepEqual(await flood("third"), { 429: 3_000 })) <= 6, "on a server that has not met any of them");

  // The answers get lost: the client itself sends a command that failed a second time.
  network.mock.mockImplementation(async (url, init) => { await database.fetch(url, init); throw new Error("too late"); });
  assert.ok(await cost(() => statuses(times(2_000, () => leave(many[0])))) <= 2 * 2);
  network.mock.mockImplementation(database.fetch);
  assert.deepEqual(await (await leave(many[0])).json(), { ok: true, ended: true });
});

test("after a question that failed, a burst again asks only once", async t => {
  const { network, database, open } = await start(t);
  network.mock.mockImplementation(async (url, init) => { await database.fetch(url, init); throw new Error("too late"); });
  for (let round = 0; round < 3; round += 1) await statuses(times(300, () => open("plan", { server: "slow" })));
  // The client itself sends a command that failed a second time.
  assert.ok(database.commands.filter(([command]) => command === "INCR").length <= 2 * 3);
  // Whoever waited for that question asks once more, all of them together.
  assert.ok(database.commands.filter(([command]) => command === "INCRBY").length <= 2 * 3);
});

test("one sign-in cannot use up the day of the others on the same server", async t => {
  const { account, cost, open, change, cookies: [owner, stolen] } = await start(t, { agreed: false });
  const protect = (cookie, action = "withdraw") => change({ action, id: account }, { address: "account", cookie });
  const share = REQUESTS_PER_DAY["account-protect"][1];
  assert.deepEqual(await statuses(times(500, () => protect(stolen))), { 200: share, 429: 500 - share });
  assert.equal(await cost(() => protect(stolen, "end-others")), 0);
  assert.equal(await cost(async () => assert.equal((await change({ agree: false }, { address: "agreement", cookie: stolen })).status, 429)), 0, "taking the agreement back counts with these");
  assert.deepEqual(await statuses(times(500, () => open("account", { cookie: stolen }))), { 200: REQUESTS_PER_DAY["account-read"][1], 429: 500 - REQUESTS_PER_DAY["account-read"][1] });
  assert.equal((await open("account", { cookie: owner })).status, 200);
  assert.equal((await open("history", { cookie: owner })).status, 200);
  assert.equal((await protect(owner)).status, 200);
  for (const [account, signIn] of [REQUESTS_PER_DAY.plan, REQUESTS_PER_DAY["history-read"], REQUESTS_PER_DAY["history-delete"], REQUESTS_PER_DAY["account-read"], REQUESTS_PER_DAY["account-protect"]]) assert.ok(signIn < account);
});

test("a stolen cookie takes nothing from an owner whom Telegram has just confirmed, on however many servers it is used", async t => {
  const { account, cost, open, change } = await start(t, { agreed: false });
  const stolen = signIn(account, 11), other = signIn(account);
  const servers = ["first", "second", "third"];
  const protect = (cookie, action, server) => change({ action, id: account }, { address: "account", cookie, server });
  // Without a confirmation these buttons do nothing, so they cost nothing either, and count for nothing.
  assert.equal(await cost(async () => { for (const server of servers) for (const action of ["end-others", "delete"]) assert.equal((await protect(stolen, action, server)).status, 401); }), 0);
  for (const server of servers) for (const cookie of [stolen, other]) await statuses(times(100, () => Promise.all([open("history", { cookie, server }), open("account", { cookie, server }), protect(cookie, "withdraw", server)])));
  const left = await Promise.all(servers.map(async server => [(await open("history", { cookie: other, server })).status, (await open("account", { cookie: other, server })).status, (await protect(other, "withdraw", server)).status]));
  assert.deepEqual(left, servers.map(() => [429, 429, 429]), "the ordinary day is used up everywhere");

  const owner = signIn(account, 0);
  for (const server of servers) {
    assert.deepEqual([(await open("history", { cookie: owner, server })).status, (await open("account", { cookie: owner, server })).status], [200, 200], server);
  }
  const answer = await protect(owner, "end-others", "second");
  assert.equal(answer.status, 200);
  assert.equal((await (await open("account", { cookie: stolen, server: "new" })).json()).signedIn, false, "the stolen cookie is thrown out");

  // The owner's own number has an end too: the database is a free plan.
  const flood = await statuses(times(200, () => open("account", { cookie: owner })));
  assert.ok(flood[200] <= CONFIRMED_REQUESTS_PER_SIGN_IN["account-read"] && flood[429] >= 200 - CONFIRMED_REQUESTS_PER_SIGN_IN["account-read"]);
});

test("somebody who gets hold of a sign-in in its first minutes cannot keep the owner from ending it either", async t => {
  const { account, open, change } = await start(t, { agreed: false });
  const servers = ["first", "second", "third"];
  const protect = (cookie, action, server) => change({ action, id: account }, { address: "account", cookie, server });
  // The owner has just signed in on somebody else's computer and gone away.
  const left = signIn(account, 2);
  for (const server of servers) await statuses(times(120, () => Promise.all([open("history", { cookie: left, server }), open("account", { cookie: left, server }), protect(left, "withdraw", server)])));
  assert.deepEqual(await statuses(servers.map(server => open("account", { cookie: left, server }))), { 429: 3 });

  for (const minutes of [30, 660]) {
    t.mock.timers.setTime(NOON + minutes * 60_000);
    const owner = `${SESSION_COOKIE}=${issueSession(newSession(account, Date.now()), Date.now(), secret)}`;
    for (const server of [...servers, "new"]) assert.deepEqual(await statuses([open("history", { cookie: owner, server }), open("account", { cookie: owner, server })]), { 200: 2 }, server);
    assert.equal((await protect(owner, "end-others", "second")).status, 200);
    assert.equal((await (await open("history", { cookie: left, server: `after ${minutes}` })).json()).signedIn, false);
  }
});

test("whoever loads the account page often right after signing in only goes over to the ordinary day", async t => {
  const { account, database, open } = await start(t);
  const owner = signIn(account, 0), own = CONFIRMED_REQUESTS_PER_SIGN_IN["account-read"];
  assert.deepEqual(await statuses(times(own + 20, () => open("account", { cookie: owner }))), { 200: own + 20 });
  // Another server learns from the database that the sign-in's own requests are gone.
  assert.deepEqual(await statuses([open("account", { cookie: owner, server: "second" })]), { 200: 1 });
  const counters = [...database.data].filter(([key]) => key.includes(":requests:account-read")).map(([key, { value }]) => [key.split(":")[2], Number(value)]);
  assert.deepEqual(new Map(counters), new Map([["account-read-confirmed", own + 1], ["account-read", 21]]));
});

test("whoever shares the cookie with a thief can still sign out, which ends the copy, and sign in again", async t => {
  const { account, cost, open, change, cookies: [cookie] } = await start(t);
  for (const address of ["history", "account", "plan"]) await statuses(times(150, () => open(address)));
  assert.deepEqual([(await open("history")).status, (await open("account")).status], [429, 429]);
  assert.equal((await change({}, { address: "auth/logout" })).status, 200);
  // Now nobody can use it, on this server or another one, and here it costs nothing any more.
  assert.equal(await cost(async () => assert.equal((await (await open("history")).json()).signedIn, false)), 0);
  assert.equal((await (await open("history", { cookie, server: "after the sign-out" })).json()).signedIn, false);
  assert.equal((await (await open("history", { cookie: signIn(account, 0) })).json()).signedIn, true);
});

test("when the day is used up, the history can still be switched off and deleted by the account the page names", async t => {
  const { account, cost, database, open, change, flooding } = await start(t);
  await change({ action: "enable" });
  await change(save(1));
  await statuses(times(3 * READS, () => open("history", { cookie: flooding() })));
  let answer;
  assert.equal(await cost(async () => { answer = await open("history"); }), 0);
  assert.equal(answer.status, 429);
  assert.deepEqual(await answer.json(), { error: "Too many requests", available: true, id: account });

  const kept = () => [...database.data.keys()].filter(key => key.includes(":history:") && !key.endsWith(":avatars"));
  assert.notDeepEqual(kept(), []);
  assert.equal((await change({ action: "disable", account: account + 1 })).status, 409, "the page of somebody else");
  assert.notDeepEqual(kept(), []);
  assert.equal((await change({ action: "disable", account })).status, 200);
  assert.deepEqual(kept().filter(key => key.includes(String(account))), []);
});

test("the account page knows who is signed in also while the site keeps no history", async t => {
  const { account, open } = await start(t);
  process.env.HISTORY_ENABLED = "false";
  t.after(() => { process.env.HISTORY_ENABLED = "true"; });
  assert.deepEqual(await (await open("history")).json(), { available: false, signedIn: true, id: account, saving: "off", checks: [], chats: [] });
  assert.deepEqual(await (await open("history", { cookie: "" })).json(), { available: false, signedIn: false, saving: "off", checks: [], chats: [] });
});

test("the buttons of an account page do nothing to somebody else who has signed in since then", async t => {
  const { account, change, open } = await start(t);
  await change({ action: "enable", account });
  await change(save(1));
  for (const action of ["disable", "enable", "remove"]) assert.equal((await change({ action, account: account + 1, kind: "check", id: save(1).id })).status, 409);
  assert.equal((await (await open("history")).json()).checks.length, 1);
  assert.equal((await change({ action: "remove", account, kind: "check", id: save(1).id })).status, 200);
});

test("a sign-in that was ended uses up nothing of the account's day", async t => {
  const { database, cost, open, cookies: [owner, ended] } = await start(t);
  const [, , , , number] = ended.split(".");
  database.data.set(`site:ended:${sessionKey(number)}`, { value: "1", until: Infinity });
  // All at once, while the server has not heard of the ending yet.
  assert.deepEqual((await Promise.all(times(READS, () => open("history", { cookie: ended })))).map(({ status }) => status).filter(status => status !== 200 && status !== 429), []);
  assert.equal(database.commands.filter(([command]) => command === "INCR").length, 0);
  assert.equal(await cost(async () => { for (let count = 0; count < 500; count += 1) assert.equal((await (await open("history", { cookie: ended })).json()).signedIn, false); }), 0, "afterwards the server knows");
  const { 200: read } = await statuses(times(REQUESTS_PER_DAY["history-read"][1], () => open("history", { cookie: owner })));
  assert.equal(read, REQUESTS_PER_DAY["history-read"][1]);
});

test("visits stop at the daily limit too", async t => {
  const [limit] = REQUESTS_PER_DAY.visit;
  for (const [agreed, status, most] of [[true, 200, 6], [false, 409, 5]]) {
    const { cost, change, flooding } = await start(t, { agreed });
    const visit = () => change({ page: "/", locale: "uz" }, { address: "visit", cookie: flooding() });
    assert.ok(await cost(async () => assert.deepEqual(await statuses(times(1_000, visit)), { [status]: limit, 429: 1_000 - limit })) <= most * limit + 20, String(agreed));
    t.mock.timers.reset();
    t.mock.restoreAll();
  }
});

test("the tick itself is counted for an account and costs a visitor without one nothing", async t => {
  const { cost, change, flooding } = await start(t, { agreed: false });
  const tick = cookie => change({ agree: true, version: 2, page: "/", locale: "uz" }, { address: "agreement", cookie });
  const [limit] = REQUESTS_PER_DAY["account-agree"];
  assert.equal(await cost(async () => assert.deepEqual(await statuses(times(500, () => tick(""))), { 200: 500 })), 0);
  assert.ok(await cost(async () => assert.deepEqual(await statuses(times(500, () => tick(flooding()))), { 200: limit, 429: 500 - limit })) <= 20 * limit);
  assert.equal(await cost(async () => { for (let count = 0; count < 100; count += 1) await tick(flooding()); }), 0);
});

test("what somebody does is recorded no more often in a day than the list has places", async t => {
  const { database, change } = await start(t);
  for (let count = 0; count < SAVES; count += 1) await change({ action: "enable" });
  await Promise.all(globalThis.afterAnswers);
  assert.equal(database.commands.filter(([command, script]) => command === "EVAL" && script === "rufact-activity-record-v2").length, MAX_ACTIONS);
});

test("an account that uses up every limit stays within the sum in docs/SECURITY.md", () => {
  // The dearest request of each kind, in commands. A day's share of the free plan is 16,129 for the whole site.
  const price = {
    "analyze": 18, "extract": 7, "plan": 3, "invoice": 8, "history-read": 8, "history-save": 11, "history-delete": 11,
    "account-read": 5, "account-agree": 17, "account-protect": 14, "visit": 11, "sign-in": 23,
  };
  assert.deepEqual(Object.keys(REQUESTS_PER_DAY).filter(kind => kind !== "admin-sign-in").sort(), Object.keys(price).sort(), "a new kind needs a price");
  const sum = (kinds, count) => kinds.reduce((total, kind) => total + price[kind] * count(kind), 0);
  const ordinary = sum(Object.keys(price), kind => REQUESTS_PER_DAY[kind][0]);
  // Every sign-in brings requests of its own, before and after midnight. An action is recorded with four commands.
  const own = 2 * REQUESTS_PER_DAY["sign-in"][0] * sum(Object.keys(CONFIRMED_REQUESTS_PER_SIGN_IN), kind => CONFIRMED_REQUESTS_PER_SIGN_IN[kind]);
  assert.ok(ordinary + own + 4 * MAX_ACTIONS <= 15_500, `${ordinary} + ${own} + ${4 * MAX_ACTIONS}`);
});

test("many sign-ins of one account share one limit of questions about sign-ins", async t => {
  const { account, database } = await start(t);
  const cookies = times(8, () => signIn(account));
  // The second API asks this way: it names no kind. This server still counts the questions of each sign-in and account.
  const { currentSession } = await loadFile("src/modules/account/server/current-session.ts");
  const answers = [];
  for (const cookie of cookies) answers.push(...await Promise.all(times(1_100, () => currentSession(cookie))));
  assert.equal(answers.filter(({ state }) => state === "in").length, 3_000);
  assert.ok(answers.every(({ state }) => state === "in" || state === "busy"));
  assert.ok(database.commands.length <= 6 && database.commands.every(([command]) => command === "MGET"), "whoever comes at the same moment shares a question");
});

test("asking for invoices without end costs no more than a few of them", async t => {
  const { database, change, flooding } = await start(t);
  const [limit] = REQUESTS_PER_DAY.invoice;
  const ask = body => change(body, { address: "plan", cookie: flooding() });
  assert.deepEqual(await statuses(times(50, () => ask({ plan: "gold" }))), { 400: 50 });
  assert.deepEqual(database.commands, [], "what cannot become an invoice costs nothing");
  // Telegram is not there, so none of these becomes an invoice. The limit of ten minutes lets five of them in.
  assert.deepEqual(await statuses(times(1_000, () => ask({ plan: "plus", locale: "uz" }))), { 429: 995, 503: 5 });
  assert.ok(database.commands.length <= 8 * limit, `${database.commands.length} commands`);
});
