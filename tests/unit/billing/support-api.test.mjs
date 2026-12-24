import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getTranslations } from "#src/shared/i18n/i18n.ts";
import { supportCopy } from "#src/shared/i18n/support-copy.ts";
import { STARS_AMOUNTS, STARS_MIN_AMOUNT, STARS_MAX_AMOUNT } from "#src/modules/billing/domain/support.ts";

import { handleSupportStarsRequest } from "#src/modules/billing/server/support-http.ts";
import { SupportError } from "#src/modules/billing/application/support-service.ts";
import { handlePlanInvoiceRequest } from "#src/modules/billing/server/plan-http.ts";
import { rateLimitPlanRequest, rateLimitSupportRequest, rateLimitTelegramSupport } from "#src/platform/rate-limit.ts";

function request(body = { amount: 100, locale: "uz" }, headers = {}, method = "POST") {
  return new Request("https://rufact.example/api/support/stars", {
    method,
    headers: { host: "rufact.example", origin: "https://rufact.example", "content-type": "application/json", ...headers },
    ...(method === "GET" ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

function dependencies(overrides = {}) {
  const calls = [];
  return {
    calls,
    enabled: () => true,
    limit: async () => ({ allowed: true, configured: true, limit: 5, remaining: 4, reset: Date.now() + 60_000 }),
    createInvoice: async input => {
      calls.push(input);
      return { url: "https://t.me/$mock_invoice", privateReference: "never-send-this" };
    },
    ...overrides,
  };
}

test("existing i18n exposes complete non-empty Support translations in all three languages", () => {
  for (const locale of ["uz", "ru", "en"]) {
    const copy = getTranslations(locale).support;
    assert.deepEqual(copy, supportCopy[locale]);
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(supportCopy.en).sort());
    assert.ok(Object.values(copy).every(value => typeof value === "string" && value.trim().length > 0));
  }
});

test("website invoice endpoint returns only a URL, no success or financial identifiers", async () => {
  for (const locale of ["uz", "ru", "en"]) {
    for (const amount of [...STARS_AMOUNTS, STARS_MIN_AMOUNT, 7, 15, 50, 100, 250, STARS_MAX_AMOUNT]) {
      const deps = dependencies();
      const response = await handleSupportStarsRequest(request({ amount, locale }), deps);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { url: "https://t.me/$mock_invoice" });
      assert.deepEqual(deps.calls, [{ amount, locale }]);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    }
  }
});

test("disabled or missing configuration never calls the limiter or payment provider", async () => {
  const deps = dependencies({ enabled: () => false, limit: () => assert.fail("unexpected rate-limit call") });
  const response = await handleSupportStarsRequest(request(), deps);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "disabled" });
  assert.equal(deps.calls.length, 0);
});

test("only same-origin JSON POST requests can create invoices", async () => {
  for (const [source, status] of [
    [request(undefined, {}, "GET"), 405],
    [request(undefined, { origin: "https://other.example" }), 403],
    [request(undefined, { origin: "null" }), 403],
    [request(undefined, { "sec-fetch-site": "cross-site" }), 403],
    [request(undefined, { "sec-fetch-site": "same-site" }), 403],
    [request(undefined, { "content-type": "text/plain" }), 415],
  ]) {
    const deps = dependencies();
    const response = await handleSupportStarsRequest(source, deps);
    assert.equal(response.status, status);
    assert.equal(deps.calls.length, 0);
  }
  const missingOrigin = request();
  missingOrigin.headers.delete("origin");
  assert.equal((await handleSupportStarsRequest(missingOrigin, dependencies())).status, 403);
});

test("malformed amounts, locale, extra payment status, identity and arrays are rejected", async () => {
  for (const body of [
    "{", "", null, [], 50, { amount: 100 }, { locale: "en" },
    { amount: "50", locale: "en" }, { amount: "15", locale: "en" }, { amount: 100.5, locale: "en" },
    { amount: -50, locale: "en" }, { amount: 0, locale: "en" },
    { amount: STARS_MAX_AMOUNT + 1, locale: "en" }, { amount: Number.MAX_SAFE_INTEGER + 1, locale: "en" },
    { amount: Infinity, locale: "en" }, { amount: -Infinity, locale: "en" }, { amount: NaN, locale: "en" },
    { amount: true, locale: "en" }, { amount: {}, locale: "en" }, { amount: [], locale: "en" },
    '{"amount":1e309,"locale":"en"}', '{"amount":NaN,"locale":"en"}',
    { amount: 100, locale: "unknown" },
    { amount: 100, locale: "en", paid: true }, { amount: 100, locale: "en", telegramUserId: 42 },
    { amount: 100, locale: "en", currency: "XTR" },
  ]) {
    const deps = dependencies();
    assert.equal((await handleSupportStarsRequest(request(body), deps)).status, 400, JSON.stringify(body));
    assert.equal(deps.calls.length, 0);
  }
});

test("body limit applies to actual streamed bytes, forged length, and declared size", async () => {
  for (const headers of [{}, { "content-length": "1" }, { "content-length": "2000" }]) {
    const deps = dependencies();
    const response = await handleSupportStarsRequest(request(" ".repeat(1200), headers), deps);
    assert.equal(response.status, 413);
    assert.equal(deps.calls.length, 0);
  }
});

test("aborted requests cannot create invoices", async () => {
  const controller = new AbortController();
  controller.abort();
  const source = new Request(request(), { signal: controller.signal });
  const deps = dependencies();
  assert.equal((await handleSupportStarsRequest(source, deps)).status, 400);
  assert.equal(deps.calls.length, 0);
});

test("invoice limit exhaustion and protection failure are fail-closed", async () => {
  for (const configured of [true, false]) {
    const deps = dependencies({ limit: async () => ({ configured, allowed: false, limit: 5, remaining: 0, reset: Date.now() + 20_000 }) });
    const response = await handleSupportStarsRequest(request(), deps);
    assert.equal(response.status, configured ? 429 : 503);
    if (configured) assert.ok(Number(response.headers.get("retry-after")) > 0);
    assert.equal(deps.calls.length, 0);
  }
});

test("Redis, provider and disabled errors return sanitized messages", async () => {
  for (const error of [new Error("https://api.telegram.org/botSECRET/redis?payload=PRIVATE"), new SupportError("disabled")]) {
    const deps = dependencies({ createInvoice: async () => { throw error; } });
    const response = await handleSupportStarsRequest(request(), deps);
    assert.equal(response.status, 503);
    const text = await response.text();
    assert.doesNotMatch(text, /SECRET|PRIVATE|telegram.org|redis/);
  }
  const deps = dependencies({ limit: async () => { throw new Error("SECRET"); } });
  assert.deepEqual(await (await handleSupportStarsRequest(request(), deps)).json(), { error: "unavailable" });
});

test("unsafe invoice redirects never leave the server", async () => {
  for (const url of ["javascript:alert(1)", "https://t.me.evil.example/$x", "https://evil.example/$x", "https://t.me/$ok?redirect=evil", "https://user:secret@t.me/$x"]) {
    const response = await handleSupportStarsRequest(request(), dependencies({ createInvoice: async () => ({ url }) }));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: "unavailable" });
  }
});

const DAY = 86_400_000;
const started = Date.now();
let testDay = 0;
/**
 * The real counters with their documented limits, in memory: no database, and days that no other test has used.
 * Returns a function that lets time pass.
 */
function memoryCounters(t) {
  for (const name of ["NODE_ENV", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN",
    "SUPPORT_RATE_LIMIT_MAX", "SUPPORT_RATE_LIMIT_WINDOW_SECONDS", "SUPPORT_DAILY_LIMIT"]) {
    const before = process.env[name];
    delete process.env[name];
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
  testDay += 5;
  let now = started + testDay * DAY;
  t.mock.method(Date, "now", () => now);
  return milliseconds => { now += milliseconds; };
}
const visitor = (address, body) => request(body, { "x-forwarded-for": address });
/** A signed-in account asks for a plan from an address: the real handler with the real counters. */
const buyPlan = (account, address) => handlePlanInvoiceRequest(new Request("https://rufact.example/api/plan", {
  method: "POST", headers: { host: "rufact.example", origin: "https://rufact.example", "x-forwarded-for": address, cookie: "rufact_agreed=2" }, body: '{"plan":"plus"}',
}), { ...dependencies(), hasCookie: () => true, session: async () => ({ state: "in", ticket: { id: account } }), limit: rateLimitPlanRequest });

test("broken requests are not counted, so they cannot use up the day's invoices", async t => {
  memoryCounters(t);
  let counted = 0;
  const limit = source => { counted += 1; return rateLimitSupportRequest(source); };
  const broken = [
    ["{", 400], ["", 400], [{ amount: 0, locale: "en" }, 400], [{ amount: 10, locale: "unknown" }, 400],
    [{ amount: 10, locale: "en", paid: true }, 400], [" ".repeat(1200), 413],
  ];
  // More than the budget of a day, each from an address of its own, so no limit per address stands in the way.
  for (let count = 0; count < 150; count += 1) {
    const [body, status] = broken[count % broken.length];
    const deps = dependencies({ limit });
    assert.equal((await handleSupportStarsRequest(visitor(`198.51.100.${count}`, body), deps)).status, status, `broken request ${count + 1}`);
    assert.equal(deps.calls.length, 0);
  }
  assert.equal((await handleSupportStarsRequest(visitor("203.0.113.7"), dependencies({ limit }))).status, 200, "the next visitor gets an invoice");
  assert.equal(counted, 1, "only the request that could become an invoice was counted");
});

test("visitors without a sign-in cannot use up the invoices of signed-in buyers and of the bot", async t => {
  const later = memoryCounters(t);
  const ask = address => handleSupportStarsRequest(visitor(address), dependencies({ limit: rateLimitSupportRequest }));
  // Correct requests, five from each of 20 addresses: each stays within its own limit, and together they use up the day.
  for (let count = 0; count < 100; count += 1) assert.equal((await ask(`198.51.100.${count % 20}`)).status, 200);
  const late = await ask("203.0.113.7");
  assert.equal(late.status, 429);
  assert.equal(late.headers.get("retry-after"), "86400");

  assert.equal((await rateLimitTelegramSupport("bot-user")).allowed, true, "the bot still makes invoices");
  assert.equal((await buyPlan(42, "203.0.113.8")).status, 200, "a signed-in buyer still gets one");

  later(DAY);
  assert.equal((await ask("203.0.113.7")).status, 200, "the support page has invoices again the next day");
});

test("one Telegram account gets ten invoices a day for plans and ten in the bot, and the rest stays for others", async t => {
  const later = memoryCounters(t);
  const ways = {
    plans: async (account, count) => (await buyPlan(account, `192.0.2.${count}`)).status === 200,
    bot: async account => (await rateLimitTelegramSupport(`payer-${account}`)).allowed,
  };
  for (const [way, ask] of Object.entries(ways)) {
    let own = 0, others = 0;
    // Eight at once from one address: the limit of five in ten minutes refuses three, and that costs the account nothing.
    for (let count = 0; count < 8; count += 1) if (await ask(1, 0)) own += 1;
    later(600_000);
    // Then a new address every time and never more than five in ten minutes: only the account itself can be refused.
    for (let count = 1; count < 100; count += 1) {
      if (await ask(1, count)) own += 1;
      later(120_000);
    }
    // The last moment of the day: the account still has none, and nobody else has lost one.
    later(DAY - 600_000 - 99 * 120_000 - 1);
    if (await ask(1, 200)) own += 1;
    for (let count = 100; count < 200; count += 1) if (await ask(count, count)) others += 1;
    assert.deepEqual([own, others], [10, 90], way);
    later(1);
    assert.equal(await ask(1, 200), true, `${way}: the account gets invoices again the next day`);
  }
});

test("an account's share of the day follows SUPPORT_DAILY_LIMIT, and is never zero", async t => {
  const later = memoryCounters(t);
  for (const [daily, share] of [["250", 25], ["30", 3], ["5", 1], ["0", 10]]) {
    process.env.SUPPORT_DAILY_LIMIT = daily;
    let allowed = 0;
    for (let count = 0; count < 40; count += 1) if ((await rateLimitPlanRequest(visitor(`192.0.2.${count}`), 1)).allowed) allowed += 1;
    assert.equal(allowed, share, `SUPPORT_DAILY_LIMIT=${daily}`);
    later(DAY);
  }
});

test("the support page, the plans and the bot are each wired to their own budget", async () => {
  // These files need the framework, so the tests cannot load them and read them instead.
  for (const [file, limiter, ...identity] of [
    ["src/app/api/support/stars/route.ts", "rateLimitSupportRequest"],
    ["src/app/api/plan/route.ts", "rateLimitPlanRequest", "session: request => currentSession(request.headers.get(\"cookie\"), \"invoice\"),"],
    ["src/modules/telegram/server/telegram.ts", "rateLimitTelegramSupport", "userKey: botUserKey,",
      "if (process.env.NODE_ENV === \"production\" && (!secret || secret.length < 32)) throw"],
  ]) {
    const source = await readFile(new URL(`../../../${file}`, import.meta.url), "utf8");
    assert.match(source, new RegExp(`\\blimit: ${limiter},`, "u"), file);
    const named = source.match(/\brateLimit(?:SupportRequest|PlanRequest|TelegramSupport)\b/gu);
    assert.deepEqual([...new Set(named)], [limiter], `${file} names no other invoice budget`);
    for (const line of identity) assert.ok(source.includes(line), `${file} no longer has: ${line}`);
  }
  const key = "botUserKey = (id: number) => createHmac(\"sha256\", process.env.RATE_LIMIT_HASH_SECRET?.trim() || \"local-telegram-development\").update(String(id)).digest(\"hex\");";
  assert.ok((await readFile(new URL("../../../src/modules/telegram/server/bot-account.ts", import.meta.url), "utf8")).includes(key), "the bot counts by a keyed hash of the ID");
});

const invoiceWays = {
  "support page": count => rateLimitSupportRequest(visitor(`198.51.100.${count}`)),
  plans: count => rateLimitPlanRequest(visitor(`192.0.2.${count}`), 7_000_000_000 + count),
  bot: count => rateLimitTelegramSupport(`payer-${count}`),
};

test("the support page, the plans and the bot each have 100 invoices a day, and five in ten minutes for one client", async t => {
  const later = memoryCounters(t);
  // Side by side: two ways that shared a budget would both end at 50.
  const allowed = Object.fromEntries(Object.keys(invoiceWays).map(way => [way, 0]));
  for (let count = 0; count < 120; count += 1) {
    for (const [way, ask] of Object.entries(invoiceWays)) if ((await ask(count)).allowed) allowed[way] += 1;
  }
  assert.deepEqual(allowed, { "support page": 100, plans: 100, bot: 100 });

  later(2 * DAY);
  for (const [way, ask] of Object.entries(invoiceWays)) {
    const answers = [];
    for (let count = 0; count < 6; count += 1) answers.push((await ask(1)).allowed);
    later(599_999);
    answers.push((await ask(1)).allowed);
    later(1);
    answers.push((await ask(1)).allowed);
    assert.deepEqual(answers, [true, true, true, true, true, false, false, true], way);
    // The two refusals took nothing from the day: six invoices are gone, and 94 other clients still get one.
    let others = 0;
    for (let count = 2; count < 122; count += 1) if ((await ask(count)).allowed) others += 1;
    assert.equal(others, 94, way);
  }
});

test("one address has five requests in all for the support page and the plans", async t => {
  memoryCounters(t);
  const answers = [];
  for (let count = 0; count < 4; count += 1) {
    for (const limit of [rateLimitSupportRequest, rateLimitPlanRequest]) answers.push((await limit(visitor("203.0.113.40"), 42)).allowed);
  }
  assert.deepEqual(answers, [true, true, true, true, true, false, false, false]);
});

test("in production every way has a counter of its own in Redis, and a broken or silent Redis closes all of them", async t => {
  memoryCounters(t);
  const settings = { NODE_ENV: "production", UPSTASH_REDIS_REST_URL: "https://redis.invalid", UPSTASH_REDIS_REST_TOKEN: "test-only",
    RATE_LIMIT_HASH_SECRET: "test-support-hmac-secret-at-least-32-characters", RATE_LIMIT_NAMESPACE: "invoice-test" };
  for (const [name, value] of Object.entries(settings)) {
    const before = process.env[name];
    process.env[name] = value;
    t.after(() => { if (before === undefined) delete process.env[name]; else process.env[name] = before; });
  }
  const perDay = new Map(), sliding = new Map(), days = new Map();
  let redis = "works";
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    if (redis === "broken" || init.body.includes(redis)) throw new Error("no connection");
    if (redis === "silent") return new Promise((_, reject) => { init.signal.addEventListener("abort", () => reject(init.signal.reason)); });
    // Stands in for both limiter scripts: the daily one names a single key, the one per client names two. The day of an
    // address is no script but a plain count.
    return Response.json(JSON.parse(init.body).map(([name, counted, names, key, ...rest]) => {
      if (name === "expire") return { result: 1 };
      if (name === "incr") { days.set(counted, (days.get(counted) ?? 0) + 1); return { result: days.get(counted) }; }
      const counters = names === 1 ? perDay : sliding;
      const used = (counters.get(key) ?? 0) + 1, limit = Number(rest[names - 1]);
      counters.set(key, used);
      return { result: [names === 1 ? used : limit - used, limit] };
    }));
  });
  for (const ask of Object.values(invoiceWays)) {
    for (const count of [1, 2]) assert.deepEqual([(await ask(count)).configured, (await ask(count)).allowed], [true, true]);
  }
  const used = scope => [...perDay].filter(([key]) => key.startsWith(`invoice-test:${scope}:`)).map(([, count]) => count);
  assert.deepEqual(used("support-global"), [4, 4, 4], "three counters, and none of them saw another way's requests");
  assert.deepEqual(used("support-account"), [2, 2, 2, 2], "one for each of the two buyers and the two payers, none for the support page");
  const today = new Date().toISOString().slice(0, 10);
  assert.deepEqual([...days].map(([key, count]) => [key.split(":").slice(0, 3).join(":"), key.endsWith(`:${today}`), count]),
    ["site", "site"].map(way => [`invoice-test:day:invoice-${way}`, true, 2]), "one day for each address of the support page; accounts and the bot count theirs elsewhere");
  assert.ok([...perDay.keys(), ...sliding.keys(), ...days.keys()].every(key => !/198\.51|192\.0|7000000/u.test(key)), "addresses and account ids are stored as keyed hashes only");
  const hashed = value => createHmac("sha256", settings.RATE_LIMIT_HASH_SECRET).update(value).digest("hex");
  for (const [counters, start] of [[sliding, `support:support:${hashed("192.0.2.1")}:`], [perDay, `support-account:support-account:plans:${hashed("telegram:7000000001")}:`],
    [perDay, "support-account:support-account:bot:payer-1:"]]) {
    assert.ok([...counters.keys()].some(key => key.startsWith(`invoice-test:${start}`)), start);
  }

  // Without a strong secret nobody can be told apart, so nobody gets an invoice. The bot's route refuses before it counts.
  for (const secret of ["", "too-short"]) {
    process.env.RATE_LIMIT_HASH_SECRET = secret;
    for (const way of ["support page", "plans"]) {
      const answer = await invoiceWays[way](6);
      assert.deepEqual([answer.configured, answer.allowed], [false, false], `${way} with the secret "${secret}"`);
    }
  }
  process.env.RATE_LIMIT_HASH_SECRET = settings.RATE_LIMIT_HASH_SECRET;

  // One counter that fails is enough to close the door, whichever it is.
  for (const [scope, closed] of [[":support-account:", ["plans", "bot"]], [":support-global:", Object.keys(invoiceWays)]]) {
    redis = scope;
    for (const [way, ask] of Object.entries(invoiceWays)) {
      const answer = await ask(5);
      assert.deepEqual([answer.configured, answer.allowed], closed.includes(way) ? [false, false] : [true, true], `${way} without ${scope}`);
    }
  }

  redis = "broken";
  for (const [way, ask] of Object.entries(invoiceWays)) {
    const answer = await ask(3);
    assert.deepEqual([answer.configured, answer.allowed], [false, false], way);
  }

  // Without any answer the library lets a request pass after three seconds; the site must not.
  redis = "silent";
  // The time limit of a database request does not keep the process running. Without a timer of its own, Node 22 ends
  // the run here before the answer comes.
  const alive = setInterval(() => {}, 1_000);
  t.after(() => clearInterval(alive));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [way, ask] of Object.entries(invoiceWays)) {
    const waiting = ask(4);
    await new Promise(setImmediate);
    t.mock.timers.tick(3_000);
    const answer = await waiting;
    assert.deepEqual([answer.configured, answer.allowed], [false, false], way);
  }
});

test("production invoice limits never fall back to local memory when Redis is missing", async () => {
  const keys = ["NODE_ENV", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN", "RATE_LIMIT_HASH_SECRET"];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    process.env.NODE_ENV = "production";
    process.env.RATE_LIMIT_HASH_SECRET = "test-support-hmac-secret-at-least-32-characters";
    for (const result of [await rateLimitSupportRequest(request()), await rateLimitPlanRequest(request(), 42), await rateLimitTelegramSupport("test-payer-hmac")]) {
      assert.equal(result.configured, false);
      assert.equal(result.allowed, false);
    }
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
