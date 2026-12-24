import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { createSealer } from "#src/modules/account/application/sealing.ts";
import { issueSession, newSession, readTicket, SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { conversationKeys } from "#src/modules/telegram/application/conversation-keys.ts";
import { createFakeUpstash } from "./helpers/fake-upstash.mjs";
import { loadFile, loadRoute } from "./helpers/load-route.mjs";

// The real routes with everything behind them, so that a check which nobody wired up is noticed. Nothing leaves this
// computer: every address except the made-up database answers with an error.
const secret = "test-only-session-secret-with-32-bytes!!";
const botToken = ["123456789", "a_made_up_token_for_these_tests_only"].join(":");
Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake", RATE_LIMIT_NAMESPACE: "site",
  RATE_LIMIT_HASH_SECRET: "test-only-hash-secret-with-32-bytes!!!!", SESSION_SECRET: secret, HISTORY_ENABLED: "true",
  TELEGRAM_BOT_USERNAME: "rufact_test_bot", TELEGRAM_BOT_TOKEN: botToken, TELEGRAM_WEBHOOK_SECRET: "a".repeat(32),
  PLANS_ENABLED: "true", PAID_DAILY_MAX_REQUESTS: "50", GEMINI_REVIEW_ENABLED: "true", GEMINI_API_KEY: "fake", TAVILY_API_KEY: "fake", VERIFY_V5_ENABLED: "true",
});
const NOON = Date.parse("2026-12-24T12:00:00Z"), DAY = 86_400_000;
const PLANS_KEY = "site:plans:15e2b0d3c33891eb:";
const SITE = { origin: "https://site.example", host: "site.example", "content-type": "application/json" };
let accounts = 6_000_000_000;

const cookieOf = (ticket, issued = NOON) => `${SESSION_COOKIE}=${issueSession(ticket, issued, secret)}`;
const ticketIn = response => readTicket(response.headers.getSetCookie().map(line => new RegExp(`^${SESSION_COOKIE}=([^;]+)`, "u").exec(line)?.[1]).find(Boolean) ?? null, Date.now(), secret);

/** What the bot's button sends to the site, signed the way Telegram signs it. */
function fromTelegram(id, secondsAgo = 10) {
  const fields = { id, first_name: "Sinovchi", auth_date: Math.floor(Date.now() / 1000) - secondsAgo };
  const lines = Object.keys(fields).sort().map(key => `${key}=${fields[key]}`).join("\n");
  return { ...fields, hash: createHmac("sha256", createHash("sha256").update(botToken).digest()).update(lines).digest("hex") };
}

function start(t) {
  t.mock.timers.enable({ apis: ["Date"], now: NOON });
  const database = createFakeUpstash({ now: () => Date.now() });
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (!String(url).startsWith("https://redis.example.invalid")) throw new Error("no network");
    // The limits by address come from a library with scripts of its own. Here they always let the request in.
    return init.body.startsWith('[["evalsha"') ? Response.json([{ result: [50, 100] }]) : database.fetch(url, init);
  });
  const account = accounts += 1;
  return {
    account, database,
    counted: () => database.commands.filter(([command]) => command === "INCR").map(([, key]) => key),
    async send(address, body, { cookie = "", server, wrapped = false } = {}) {
      const { POST } = await loadRoute(address, server);
      const upload = body instanceof FormData, { origin, host } = SITE;
      const request = new Request(`https://site.example/api/${address}`, { method: "POST", headers: { ...(upload ? { origin, host } : SITE), ...(cookie && { cookie }) }, body: upload ? body : JSON.stringify(body) });
      // Next.js hands most routes the request inside a wrapping like this one.
      return POST(wrapped ? new Proxy(request, { get: (target, name) => { const value = Reflect.get(target, name, target); return typeof value === "function" ? value.bind(target) : value; } }) : request);
    },
    async read(address, cookie, server) {
      const { GET } = await loadRoute(address, server);
      return GET(new Request(`https://site.example/api/${address}`, { headers: { cookie } }));
    },
  };
}

for (const [name, address, body] of [
  ["the website's check", "analyze", { text: "Samarqand shahri O\u2018zbekistonda joylashgan.", locale: "uz" }],
  ["the check of the second API", "v2/check", { text: "Samarqand shahri O\u2018zbekistonda joylashgan.", clientRequestId: "3f0d1c5e-6b1a-4c55-9d2e-0123456789ab" }],
]) {
  test(`${name} draws on a paid plan only while the sign-in counts and its day is not used up`, async t => {
    const { account, database, counted, send } = start(t);
    database.data.set(`${PLANS_KEY}entitlement:${account}`, { value: JSON.stringify({ plan: "pro", expiresAt: NOON + DAY }), until: Infinity });
    const ticket = newSession(account, NOON - 3_600_000), cookie = cookieOf(ticket);
    const paid = () => counted().some(key => key.startsWith(`${PLANS_KEY}use:day:${account}:`));
    const free = () => counted().some(key => key.startsWith(`${PLANS_KEY}free:day:`));

    const first = await send(address, body, { cookie, wrapped: true });
    assert.equal(first.status, 200);
    await first.text();
    assert.deepEqual([paid(), free()], [true, false]);

    const again = number => ({ ...body, ...(body.clientRequestId && { clientRequestId: `3f0d1c5e-6b1a-4c55-9d2e-ba987654321${number}` }) });
    const day = [...database.data.keys()].find(key => key.startsWith("site:requests:analyze:")), before = database.data.get(day);
    database.data.set(day, { ...before, value: "200" });
    database.commands.length = 0;
    const usedUp = await send(address, again(1), { cookie, wrapped: true, server: "third" });
    assert.equal(usedUp.status, 200, "it goes on with what everybody at this address has");
    await usedUp.text();
    assert.deepEqual([paid(), free()], [false, true]);
    database.data.set(day, before);

    assert.equal((await send("auth/logout", {}, { cookie })).status, 200);
    database.commands.length = 0;
    // Another server, which has not heard of the sign-out.
    const next = await send(address, again(2), { cookie, wrapped: true, server: "second" });
    assert.equal(next.status, 200, "a visitor without an account can still check");
    await next.text();
    assert.deepEqual([paid(), free()], [false, true]);
  });
}

test("signing in again replaces the browser's old sign-in, and the same data does not work after signing out", async t => {
  const { account, send, read } = start(t);
  const old = cookieOf(newSession(account, NOON - DAY));
  const data = fromTelegram(account);
  const signedIn = await send("auth/telegram", data, { cookie: old });
  assert.equal(signedIn.status, 200);
  const cookie = cookieOf(ticketIn(signedIn));
  assert.equal((await (await read("history", cookie)).json()).id, account);
  assert.equal((await (await read("history", old, "second")).json()).signedIn, false, "a copy of the old cookie");

  const signedOut = await send("auth/logout", {}, { cookie });
  assert.deepEqual([signedOut.status, signedOut.headers.getSetCookie().some(line => line.startsWith(`${SESSION_COOKIE}=;`))], [200, true]);
  assert.equal((await (await read("history", cookie, "second")).json()).signedIn, false, "a copy of the new cookie");
  const repeated = await send("auth/telegram", data, { server: "second" });
  assert.deepEqual([repeated.status, repeated.headers.getSetCookie()], [401, []]);
  assert.equal((await send("auth/telegram", fromTelegram(account, 5))).status, 200, "new data from Telegram");
});

test("an account signs in only so many times a day, and that stops nobody else", async t => {
  const { account, database, send } = start(t);
  const found = {};
  for (let index = 0; index < 30; index += 1) {
    const { status } = await send("auth/telegram", fromTelegram(account, index));
    found[status] = (found[status] ?? 0) + 1;
  }
  assert.deepEqual(found, { 200: 10, 429: 20 });
  database.commands.length = 0;
  assert.equal((await send("auth/telegram", fromTelegram(account, 40))).status, 429);
  assert.deepEqual(database.commands, [], "the refusals cost nothing");
  assert.equal((await send("auth/telegram", fromTelegram(accounts += 1))).status, 200);

  // The panel opens only after a new sign-in, in one browser at a time, so its admins need more of them.
  const admin = accounts += 1;
  process.env.ADMIN_TELEGRAM_IDS = String(admin);
  t.after(() => { delete process.env.ADMIN_TELEGRAM_IDS; });
  for (let index = 0; index < 40; index += 1) assert.equal((await send("auth/telegram", fromTelegram(admin, index))).status, 200);
  assert.equal((await send("auth/telegram", fromTelegram(admin, 50))).status, 429);
});

test("a renewed cookie stays the same sign-in, so ending the sign-in ends both", async t => {
  const { account, send, read } = start(t);
  const ticket = newSession(account, NOON - 3 * DAY), cookie = cookieOf(ticket, NOON - 3 * DAY);
  const renewed = ticketIn(await read("history", cookie));
  assert.deepEqual(renewed, ticket);
  assert.deepEqual((await read("history", cookieOf(ticket))).headers.getSetCookie(), [], "not more than once a day");
  await send("auth/logout", {}, { cookie: cookieOf(renewed) });
  assert.equal((await (await read("history", cookie, "second")).json()).signedIn, false);
});

test("deleting the account leaves nothing of it in the database but the sign-out itself", async t => {
  const { account, database, send, read } = start(t);
  const { botUserKey } = await loadFile("src/modules/telegram/server/bot-account.ts");
  const bot = `site:telegram:${createHash("sha256").update(botToken).digest("hex").slice(0, 16)}:`;
  const remembered = Object.values(conversationKeys(botUserKey(account))).map(key => bot + key);
  for (const key of remembered) database.data.set(key, { value: "uz", until: Infinity });
  const ticket = newSession(account, NOON), cookie = cookieOf(ticket);
  assert.equal((await send("history", { action: "enable", account }, { cookie })).status, 200);
  assert.equal((await send("history", { action: "save", kind: "check", id: "aaaaaaaa-1", data: "Toshkent" }, { cookie })).status, 200);
  assert.ok((await (await read("history", cookie)).json()).avatar);
  const names = () => [...database.data].flatMap(([key, { value }]) => value && typeof value === "object" ? Object.keys(value).map(field => `${key} ${field}`) : [key]);
  const before = names().filter(name => /history|telegram/u.test(name));
  assert.ok(before.some(name => name.includes(":history:avatars ")) && remembered.every(key => before.includes(key)));

  const deleted = await send("account", { action: "delete", id: account }, { cookie });
  assert.deepEqual([deleted.status, await deleted.json()], [200, { signedIn: false }]);
  // What stays is the sign-out, and today's counters, which name the account by a keyed hash and end by themselves.
  assert.deepEqual(names().filter(name => !/^site:(?:requests:|ended-all:)/u.test(name)), []);
  assert.equal((await (await read("history", cookieOf(newSession(account, NOON - 1)), "second")).json()).signedIn, false, "signed out everywhere");
});

test("a check, a question and an upload are recorded for the account that they count for, and after the sign-out for nobody", async t => {
  const settings = { PRIVACY_OPERATOR: "Example Person", PRIVACY_CONTACT: "privacy@rufact.example", PRIVACY_DATABASE_COUNTRY: "DE" };
  Object.assign(process.env, settings);
  t.after(() => { for (const name of Object.keys(settings)) delete process.env[name]; });
  globalThis.afterAnswers = [];
  const { account, send } = start(t), { open } = createSealer(secret, "rufact-activity-v1");
  const { activityService } = await loadFile("src/modules/activity/server/activity.ts");
  const mine = activityService().keyOf(account), cookie = cookieOf(newSession(account, NOON - 3_600_000));
  const file = new FormData();
  file.append("file", new File(["Toshkent"], "matn.txt", { type: "text/plain" }));
  const useAll = async () => {
    for (const [address, body] of [
      ["analyze", { text: "Samarqand shahri O\u2018zbekistonda joylashgan.", locale: "uz" }],
      ["chat", { messages: [{ role: "user", content: "Is there a limit on checks?" }], locale: "en" }],
      ["extract", file],
    ]) assert.equal((await send(address, body, { cookie })).status, 200, address);
  };
  /** Whom and what the database was asked to record since the last look. */
  const recorded = async () => {
    await Promise.all(globalThis.afterAnswers.splice(0));
    const sent = globalThis.fetch.mock.calls.flatMap(({ arguments: [, init] }) => String(init?.body).includes("rufact-activity-record-v1") ? JSON.parse(init.body) : []);
    globalThis.fetch.mock.resetCalls();
    return sent.map(([, , , , , whom, , , field, value]) => [whom, JSON.parse(open(value, `${whom}:${field}`)).kind]);
  };
  await useAll();
  assert.deepEqual(await recorded(), [[mine, "check"], [mine, "chat"], [mine, "upload"]]);
  await send("auth/logout", {}, { cookie });
  assert.deepEqual(await recorded(), [[mine, "sign-out"]]);
  await useAll();
  assert.deepEqual(await recorded(), []);
});

test("work after the answer that fails is written down without any data", async t => {
  const { afterResponse } = await loadFile("src/platform/after-response.ts");
  const said = t.mock.method(console, "error", () => {});
  globalThis.afterAnswers = [];
  afterResponse("Recording a visit", async () => { throw new Error("somebody's address"); });
  await Promise.all(globalThis.afterAnswers);
  assert.deepEqual(said.mock.calls.map(call => call.arguments), [["Recording a visit failed."]]);
});

test("the number of a sign-in is stored only as a hash", async t => {
  const { account, database, send } = start(t);
  const ticket = newSession(account, NOON);
  await send("auth/logout", {}, { cookie: cookieOf(ticket) });
  assert.ok(database.data.has(`site:ended:${sessionKey(ticket.number)}`));
  assert.ok(!JSON.stringify([...database.data]).includes(ticket.number));
});
