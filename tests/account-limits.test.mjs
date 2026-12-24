import assert from "node:assert/strict";
import test from "node:test";
import { HISTORY_REQUESTS_PER_DAY } from "#src/modules/account/infrastructure/history-store.ts";
import { issueSession, SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { PLANS } from "#src/modules/billing/domain/plans.ts";
import { createFakeUpstash } from "./helpers/fake-upstash.mjs";
import { loadRoute } from "./helpers/load-route.mjs";

// The real routes, the real client and a database that counts what Upstash bills: the free plan has 500,000 commands a month.
const secret = "test-only-session-secret-with-32-bytes!!";
Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake", RATE_LIMIT_NAMESPACE: "site",
  SESSION_SECRET: secret, HISTORY_ENABLED: "true", TELEGRAM_BOT_USERNAME: "rufact_test_bot",
  TELEGRAM_BOT_TOKEN: ["123456789", "a_made_up_token_for_counting_only"].join(":"),
  PLANS_ENABLED: "true", TELEGRAM_WEBHOOK_SECRET: "a".repeat(32), PAID_DAILY_MAX_REQUESTS: "50",
});
const NOON = Date.parse("2026-12-24T12:00:00Z"), DAY = 86_400_000;
const PLANS_KEY = "site:plans:15e2b0d3c33891eb:";
const { read: READS, save: SAVES, delete: DELETIONS } = HISTORY_REQUESTS_PER_DAY;
const PLAN_READS = 100;

// The servers keep their memory from test to test, so every test has an account of its own.
let accounts = 5_000_000_000;

function start(t) {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const database = createFakeUpstash({ now: () => Date.now() });
  const network = t.mock.method(globalThis, "fetch", database.fetch);
  const account = accounts += 1;
  const cookie = `${SESSION_COOKIE}=${issueSession(account, NOON, secret)}`;
  return {
    account, database, network,
    /** Runs something and tells what it cost. */
    async cost(run) {
      database.commands.length = 0;
      await run();
      return database.commands.length;
    },
    async open(address, { server, headers } = {}) {
      const { GET } = await loadRoute(address, server);
      return GET(new Request(`https://site.example/api/${address}`, { headers: { cookie, ...headers } }));
    },
    async change(body) {
      const { POST } = await loadRoute("history");
      return POST(new Request("https://site.example/api/history", {
        method: "POST", headers: { cookie, origin: "https://site.example", host: "site.example" }, body: JSON.stringify(body),
      }));
    },
  };
}
const save = number => ({ action: "save", kind: "check", id: `aaaaaaaa-${number}`, data: "Toshkent — poytaxt" });
/** How many answers of each status came back. */
async function statuses(answers) {
  const found = {};
  for (const { status } of await Promise.all(answers)) found[status] = (found[status] ?? 0) + 1;
  return found;
}
const times = (count, run) => Array.from({ length: count }, (_, index) => run(index));

test("an ordinary visit costs a few commands and is answered in full", async t => {
  const { account, database, cost, open, change } = start(t);
  const plan = { plan: "pro", expiresAt: NOON + DAY };
  database.data.set(`${PLANS_KEY}entitlement:${account}`, { value: JSON.stringify(plan), until: Infinity });

  const status = await (await open("plan")).json();
  assert.deepEqual([status.signedIn, status.current, status.limits.dailyChecks], [true, plan, PLANS.pro.dailyChecks]);
  database.commands.length = 0;
  await open("plan");
  assert.deepEqual(database.commands.map(([command]) => command), ["INCR", "GET"], "the plans page");

  assert.equal((await (await open("history")).json()).id, account);
  assert.equal(await cost(() => open("history")), 4, "the account page");
  assert.equal((await change({ action: "enable" })).status, 200);
  assert.equal((await change(save(1))).status, 200);
  assert.equal(await cost(() => change(save(2))), 7, "a check that is saved");
  assert.deepEqual((await (await open("history")).json()).checks.length, 2);
});

test("the limits leave room for the busiest honest day", async t => {
  const { open, change } = start(t);
  const kept = 25;
  assert.equal((await change({ action: "enable" })).status, 200);
  const checks = PLANS.ultra.dailyChecks;
  assert.deepEqual(await statuses(times(checks, index => change(save(index)))), { 200: checks });
  // The page loads the list again after each item that is deleted.
  assert.deepEqual(await statuses(times(kept, index => change({ action: "remove", kind: "check", id: save(index).id }))), { 200: kept });
  assert.deepEqual(await statuses(times(kept + 50, () => open("history"))), { 200: kept + 50 });
  assert.deepEqual(await statuses(times(50, () => open("plan"))), { 200: 50 });
});

for (const [name, address, limit, most] of [
  // One count and one read for each request that is let in, and once a day the end of the counter.
  ["the plans page", "plan", PLAN_READS, 2 * PLAN_READS + 1],
  // The same with the avatar, which is a script. A new account is given one first, which costs two commands more.
  ["the account page", "history", READS, 4 * READS + 1 + 2],
]) {
  test(`a flood of ${name} stops at the daily limit and then costs nothing`, async t => {
    const { cost, open, change } = start(t);
    let answers;
    assert.ok(await cost(async () => { answers = await statuses(times(3_000, () => open(address))); }) <= most, "all at once");
    assert.deepEqual(answers, { 200: limit, 429: 3_000 - limit });
    assert.equal(await cost(async () => { for (let count = 0; count < 500; count += 1) assert.equal((await open(address)).status, 429); }), 0, "one after another");

    // Another server has not met the account yet: it asks once and remembers the answer too.
    assert.equal(await cost(async () => { for (let count = 0; count < 500; count += 1) assert.equal((await open(address, { server: "second" })).status, 429); }), 1);
    assert.equal(await cost(() => statuses(times(3_000, () => open(address, { server: "third" })))), 1, "even all at once");

    // Each address has its own count, so the rest of the account still works.
    assert.equal((await open(address === "plan" ? "history" : "plan")).status, 200);
    assert.equal((await change({ action: "enable" })).status, 200);

    t.mock.timers.setTime(Date.parse("2026-12-24T23:59:59.999Z"));
    assert.equal((await open(address)).status, 429);
    t.mock.timers.setTime(Date.parse("2026-12-25T00:00:00Z"));
    assert.equal((await open(address)).status, 200, "a new day begins at midnight UTC");
  });
}

test("a flood of saves stops at the daily limit, and the account can still be opened and emptied", async t => {
  const { cost, open, change } = start(t);
  await change({ action: "enable" });
  let answers;
  // Saving is the dearest change: eight commands, once the oldest item has to make room.
  assert.ok(await cost(async () => { answers = await statuses(times(3_000, index => change(save(index)))); }) <= 8 * SAVES);
  assert.deepEqual(answers, { 200: SAVES - 1, 429: 3_000 - SAVES + 1 });
  assert.equal(await cost(() => change({ action: "made-up" })), 0, "what is no known action counts as a save");
  assert.equal((await (await open("history")).json()).checks.length, 20);
  assert.equal((await change({ action: "disable" })).status, 200);
  assert.equal((await (await open("history")).json()).enabled, false);

  answers = await statuses(times(3_000, () => change({ action: "remove", kind: "check", id: save(1).id })));
  assert.deepEqual(answers, { 200: DELETIONS - 1, 429: 3_000 - DELETIONS + 1 });
});

test("a flood of the plans page leaves the paid checks alone", async t => {
  const { account, database, open } = start(t);
  const plan = { plan: "ultra", expiresAt: NOON + DAY };
  database.data.set(`${PLANS_KEY}entitlement:${account}`, { value: JSON.stringify(plan), until: Infinity });
  await statuses(times(PLAN_READS + 1, () => open("plan")));
  assert.equal((await open("plan")).status, 429);
  const { gateSourceCheck } = await import("#src/modules/billing/server/plan-gate.ts");
  const check = await gateSourceCheck({ userId: account, freeIdentifier: null, fallback: () => assert.fail("counted as a free check") });
  assert.deepEqual([check.allowed, check.paid, check.limit], [true, true, PLANS.ultra.dailyChecks]);
});

test("both pages go on working while the database is silent", async t => {
  const { network, database, open, change } = start(t);
  network.mock.mockImplementation(async () => { throw new Error("no answer"); });
  const status = await open("plan");
  assert.equal(status.status, 200);
  // The plan is not asked for after that, or the visitor would wait twice.
  assert.ok(network.mock.calls.every(call => /"incr"/u.test(call.arguments[1].body) && !/"get"/u.test(call.arguments[1].body)));
  const table = await status.json();
  assert.deepEqual([table.plans.length, table.signedIn, table.current], [3, true, null]);
  // The account page shows its message and stays open, as before.
  assert.equal((await open("history")).status, 503);
  assert.equal((await change({ action: "enable" })).status, 503);


  network.mock.mockImplementation(database.fetch);
  assert.equal((await open("plan")).status, 200);
  assert.equal((await open("history")).status, 200);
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
  const { network, database, open } = start(t);
  // The command has run, but the site hears nothing. Asking again and again must not count again and again.
  network.mock.mockImplementation(async (url, init) => { await database.fetch(url, init); throw new Error("too late"); });
  for (let round = 0; round < 4; round += 1) await statuses(times(300, () => open("plan")));
  for (let count = 0; count < 3 * PLAN_READS; count += 1) await open("plan");
  // The client itself sends a command that failed a second time.
  assert.ok(database.commands.filter(([command]) => command === "INCR").length <= 2 * PLAN_READS);
  assert.ok(database.commands.filter(([command]) => command.startsWith("INCR")).length <= 2 * PLAN_READS, "however many are counted at once");
});

test("a refusal that arrives after midnight does not count for the new day", async t => {
  const { network, database, open } = start(t);
  await statuses(times(PLAN_READS, () => open("plan")));
  t.mock.timers.setTime(Date.parse("2026-12-24T23:59:59.999Z"));
  let answer;
  const waiting = new Promise(resolve => { answer = resolve; });
  network.mock.mockImplementation(async (url, init) => { const found = await database.fetch(url, init); await waiting; return found; });
  const late = open("plan", { server: "fourth" });
  for (let round = 0; database.commands.at(-1)[0] !== "INCR"; round += 1) {
    assert.ok(round < 10_000, "the question never came");
    await new Promise(resolve => setImmediate(resolve));
  }
  network.mock.mockImplementation(database.fetch);
  t.mock.timers.setTime(Date.parse("2026-12-25T00:00:00Z"));
  assert.equal((await open("plan", { server: "fourth" })).status, 200);
  answer();
  assert.equal((await late).status, 429);
  assert.equal((await open("plan", { server: "fourth" })).status, 200);
});

test("another site cannot use up a visitor's day, and a visitor without an account costs nothing", async t => {
  const { cost, open } = start(t);
  assert.equal(await cost(async () => {
    for (const address of ["plan", "history"]) {
      for (const site of ["cross-site", "same-site"]) assert.equal((await open(address, { headers: { "sec-fetch-site": site } })).status, 403);
      assert.equal((await open(address, { headers: { accept: "text/html,*/*;q=0.8" } })).status, 403, "opened as a page in an older browser");
      assert.equal((await open(address, { headers: { cookie: "" } })).status, 200);
      assert.equal((await open(address, { headers: { cookie: `${SESSION_COOKIE}=v1.42.99999999999.made-up` } })).status, 200);
    }
  }), 0);
  for (const address of ["plan", "history"]) {
    assert.equal((await open(address, { headers: { "sec-fetch-site": "same-origin", accept: "*/*" } })).status, 200);
    assert.equal((await open(address, { headers: { "sec-fetch-site": "none", accept: "text/html" } })).status, 200);
    assert.equal((await open(address, { headers: { accept: "*/*" } })).status, 200, "our own page in an older browser");
  }
});

test("the counters name the account only by a keyed hash, one for each address, and end by themselves", async t => {
  const { account, database, open, change } = start(t);
  for (const answer of [await open("plan"), await open("history"), await change({ action: "enable" }), await change({ action: "disable" })]) {
    assert.equal(answer.status, 200);
  }
  const counters = database.commands.filter(([command]) => command === "INCR").map(([, key]) => key);
  assert.equal(counters.length, 4);
  assert.match(counters[0], /^site:plans:15e2b0d3c33891eb:reads:[0-9a-f]{64}:2026-12-24$/u);
  assert.match(counters[1], /^site:history:rate:read:[\w-]{43}:2026-12-24$/u);
  assert.match(counters[2], /^site:history:rate:save:[\w-]{43}:2026-12-24$/u);
  assert.match(counters[3], /^site:history:rate:delete:[\w-]{43}:2026-12-24$/u);
  for (const key of counters) {
    assert.ok(!key.includes(String(account)));
    assert.equal(database.data.get(key).until, NOON + 2 * DAY);
  }
});

test("a flood from one address stops for the day, and whoever is signed in there has a day of their own", async t => {
  const { account, database, network, cost } = start(t);
  // The limit per minute is a script of its own library. Here it always lets in, so only the day can refuse.
  network.mock.mockImplementation(async (url, init) => {
    const commands = JSON.parse(init.body);
    return commands[0][0] === "evalsha" ? Response.json(commands.map(() => ({ result: [5, 10] }))) : database.fetch(url, init);
  });
  const cookie = `${SESSION_COOKIE}=${issueSession(account, NOON, secret)}`;
  const ask = async (address, { server = "day-one", headers } = {}) => {
    const { rateLimitAnalysisRequest } = await import(`../lib/server/rate-limit.ts?server=${server}`);
    return rateLimitAnalysisRequest(new Request("https://site.example/api/analyze", { method: "POST", headers: { "x-forwarded-for": address, ...headers } }));
  };
  const letIn = async (count, ...how) => (await Promise.all(times(count, () => ask(...how)))).filter(({ allowed }) => allowed).length;

  assert.ok(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9"), 200)) <= 201);
  assert.equal(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9"), 0)), 0, "a refusal costs nothing");
  assert.equal(await cost(async () => assert.equal(await letIn(1_000, "203.0.113.9", { server: "day-two" }), 0)), 1, "a new server asks once");
  const refused = await ask("203.0.113.9");
  assert.deepEqual([refused.configured, refused.reset], [true, Date.parse("2026-12-25T00:00:00Z")]);

  assert.equal((await ask("203.0.113.10")).allowed, true, "another address");
  assert.equal(await letIn(1_000, "203.0.113.9", { headers: { cookie } }), 200, "signed in behind the used-up address");
  assert.equal((await ask("203.0.113.11", { headers: { cookie } })).allowed, false, "the account's day goes along to another address");
  assert.equal((await ask("203.0.113.9", { headers: { cookie: `${SESSION_COOKIE}=v1.42.99999999999.made-up` } })).allowed, false, "a made-up sign-in is none");
  const keys = [...database.data.keys()].filter(key => key.includes(":day:"));
  assert.ok(keys.length > 0 && keys.every(key => !key.includes("203.0.113") && !key.includes(String(account))), "only hashes are stored");
  t.mock.timers.setTime(NOON + DAY);
  assert.equal((await ask("203.0.113.9")).allowed, true, "a new day");
});

test("after a question that failed, a burst again asks only once", async t => {
  const { network, database, open } = start(t);
  network.mock.mockImplementation(async (url, init) => { await database.fetch(url, init); throw new Error("too late"); });
  for (let round = 0; round < 3; round += 1) await statuses(times(300, () => open("plan", { server: "slow" })));
  // The client itself sends a command that failed a second time.
  assert.ok(database.commands.filter(([command]) => command === "INCR").length <= 2 * 3);
  // Whoever waited for that question asks once more, all of them together.
  assert.ok(database.commands.filter(([command]) => command === "INCRBY").length <= 2 * 3);
});
