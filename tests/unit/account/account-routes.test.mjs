import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { issueSession, newSession, readTicket, SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { conversationKeys } from "#src/modules/telegram/application/conversation-keys.ts";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";
import { afterAnswers, loadFile, loadRoute } from "../../helpers/load-route.mjs";

// The real routes with everything behind them, so that a check which nobody wired up is noticed. Nothing leaves this
// computer: every address except the made-up database answers with an error.
const secret = "test-only-session-secret-with-32-bytes!!";
const botToken = ["123456789", "a_made_up_token_for_these_tests_only"].join(":");
Object.assign(process.env, {
  UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake", RATE_LIMIT_NAMESPACE: "site",
  RATE_LIMIT_HASH_SECRET: "test-only-hash-secret-with-32-bytes!!!!", SESSION_SECRET: secret, HISTORY_ENABLED: "true",
  TELEGRAM_BOT_USERNAME: "rufact_test_bot", TELEGRAM_BOT_TOKEN: botToken, TELEGRAM_WEBHOOK_SECRET: "a".repeat(32),
  PLANS_ENABLED: "true", SUPPORT_CONTACT_URL: "https://example.com/help", PAID_DAILY_MAX_REQUESTS: "50", GEMINI_REVIEW_ENABLED: "true", GEMINI_API_KEY: "fake", TAVILY_API_KEY: "fake", VERIFY_V5_ENABLED: "true",
  PRIVACY_OPERATOR: "Example Person", PRIVACY_CONTACT: "privacy@rufact.example", PRIVACY_DATABASE_COUNTRY: "DE",
});
const NOON = Date.parse("2026-12-24T12:00:00Z"), DAY = 86_400_000;
const PLANS_KEY = "site:plans:15e2b0d3c33891eb:";
const SITE = { origin: "https://site.example", host: "site.example", "content-type": "application/json" };
let accounts = 6_000_000_000;

/** The browser of somebody who ticked the box in front of the site. */
const TICKED = "rufact_agreed=2";
const cookieOf = (ticket, issued = NOON) => `${SESSION_COOKIE}=${issueSession(ticket, issued, secret)}; ${TICKED}`;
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
  // What the site does after an answer still needs the made-up database.
  t.after(afterAnswers);
  return {
    account, database,
    counted: () => database.commands.filter(([command]) => command === "INCR").map(([, key]) => key),
    async send(address, body, { cookie = "", server, wrapped = false, headers } = {}) {
      const { POST } = await loadRoute(address, server);
      const upload = body instanceof FormData, { origin, host } = SITE;
      const request = new Request(`https://site.example/api/${address}`, { method: "POST", headers: { ...(upload ? { origin, host } : SITE), ...(cookie && { cookie }), ...headers }, body: upload ? body : JSON.stringify(body) });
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

test("without the tick nothing that uses a text or money works, and that is said before anything is counted or sent", async t => {
  const { account, database, send } = start(t);
  const text = "Samarqand shahri O\u2018zbekistonda joylashgan.";
  const signedIn = cookieOf(newSession(account, NOON)).split("; ")[0];
  for (const [address, body] of [
    ["analyze", { text, locale: "uz" }], ["extract", { name: "a.txt" }], ["chat", { messages: [{ role: "user", content: text }], locale: "uz" }],
    ["plan", { plan: "plus", locale: "uz" }], ["history", { action: "enable" }], ["history", { action: "save", kind: "check", id: "aaaaaaaa-1", data: text }],
  ]) {
    // Nothing, an older policy, a cookie that only looks like it, and a sign-in, which agrees to nothing by itself.
    for (const cookie of ["", "rufact_agreed=1", "xrufact_agreed=2", "rufact_agreed=22", signedIn, `${signedIn}; rufact_agreed=`]) {
      const answer = await send(address, body, { cookie });
      assert.deepEqual([answer.status, await answer.json()], [428, { error: "agree" }], `${address} ${cookie}`);
      assert.equal(answer.headers.get("cache-control")?.includes("no-store"), true, address);
    }
    // Another site does not even learn whether somebody agreed.
    for (const cookie of ["", TICKED]) assert.equal((await send(address, body, { cookie, headers: { origin: "https://elsewhere.example" } })).status, 403, address);
  }
  assert.deepEqual(database.commands, []);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});

test("signing in needs no tick, but then nothing about the person is stored", async t => {
  const { account, database, send, read } = start(t);
  const signedIn = await send("auth/telegram", fromTelegram(account));
  assert.equal(signedIn.status, 200);
  const cookie = `${SESSION_COOKIE}=${issueSession(ticketIn(signedIn), NOON, secret)}`;
  const history = await (await read("history", cookie)).json();
  assert.deepEqual([history.signedIn, history.saving, history.avatar], [true, "agree", undefined]);
  assert.equal((await send("visit", { page: "/", locale: "uz" }, { cookie })).status, 409);
  assert.equal((await send("history", { action: "save", kind: "check", id: "aaaaaaaa-1", data: "Toshkent" }, { cookie: `${cookie}; ${TICKED}` })).status, 428, "a cookie alone is not the account's agreement");
  assert.equal((await send("auth/logout", {}, { cookie })).status, 200);
  await Promise.all(globalThis.afterAnswers);
  assert.deepEqual([...database.data.keys()].filter(key => !/^site:(?:requests:|ended:)/u.test(key)), []);
});

test("a sign-in with its own tick starts the account at once, with saving switched on", async t => {
  const { account, database, send, read } = start(t);
  const signedIn = await send("auth/telegram", { ...fromTelegram(account), ticked: true }, { cookie: TICKED });
  assert.ok(signedIn.headers.getSetCookie().some(line => line.startsWith("rufact_visits=2;")));
  const cookie = cookieOf(ticketIn(signedIn));
  await Promise.all(globalThis.afterAnswers);
  // The mark for visits is renewed by every sign-in, the browser's agreement is not, so the mark can be here alone.
  const alone = await send("visit", { page: "/", locale: "uz" }, { cookie: cookie.replace(TICKED, "rufact_visits=2") });
  assert.equal(alone.status, 409);
  assert.deepEqual(alone.headers.getSetCookie().map(line => line.split(";", 1)[0]), ["rufact_visits=", "rufact_agreed="]);
  const { activityService } = await loadFile("src/modules/activity/server/activity.ts");
  const { account: row, visits, signIns, actions } = await activityService().records(account);
  assert.deepEqual(visits, []);
  assert.deepEqual(await (await read("account", cookie)).json(), { signedIn: true, id: account, offered: true, confirmed: true, erased: null, account: { agreed: row.agreed, current: true }, full: false }, "the person learns only that they agreed");
  assert.deepEqual([row.person, row.saving, row.current, signIns.length, actions.map(({ kind }) => kind)], [{ id: account, name: "Sinovchi" }, true, true, 1, ["sign-in"]]);
  assert.equal((await send("history", { action: "save", kind: "check", id: "aaaaaaaa-1", data: "Toshkent" }, { cookie })).status, 200);
  const saved = await (await read("history", cookie)).json();
  assert.deepEqual([saved.saving, saved.checks.map(({ text }) => text)], ["on", ["Toshkent"]]);
  assert.doesNotMatch(JSON.stringify([...database.data.values()].map(({ value }) => value instanceof Object ? { ...value } : value)), /Toshkent/u, "encrypted");
});

test("a tick that this browser has from before does not speak for whoever signs in", async t => {
  const { account, database, send, read } = start(t);
  const people = () => [...database.data.keys()].filter(key => key.startsWith("site:people:"));
  const names = answer => answer.headers.getSetCookie().map(line => line.split(";", 1)[0]).filter(line => !line.startsWith(SESSION_COOKIE));
  // Somebody else ticked the box at this computer and never signed in.
  const first = await send("auth/telegram", fromTelegram(account), { cookie: TICKED });
  assert.deepEqual([first.status, names(first)], [200, ["rufact_agreed="]], "the site asks this person too");
  const cookie = cookieOf(ticketIn(first));
  await Promise.all(globalThis.afterAnswers);
  assert.deepEqual([people(), (await (await read("history", cookie)).json()).saving], [[], "agree"]);

  // The account agrees, takes it back on the phone, and signs in where the older tick is still there.
  assert.equal((await send("agreement", { agree: true, id: account, version: 2, page: "/account", locale: "uz" }, { cookie })).status, 200);
  assert.equal((await send("agreement", { agree: false }, { cookie })).status, 200);
  const again = await send("auth/telegram", fromTelegram(account), { cookie: TICKED });
  assert.deepEqual([again.status, names(again)], [200, ["rufact_agreed="]]);
  await Promise.all(globalThis.afterAnswers);
  const seen = await (await read("account", cookieOf(ticketIn(again)))).json();
  const { activityService } = await loadFile("src/modules/activity/server/activity.ts");
  assert.deepEqual([seen.account, (await activityService().records(account)).actions, typeof seen.erased], [null, [], "number"]);
});

test("without the tick nothing new is stored about an account that agreed somewhere else", async t => {
  const { account, send } = start(t);
  const { activityService } = await loadFile("src/modules/activity/server/activity.ts");
  const kept = () => activityService().records(account);
  const home = cookieOf(newSession(account, NOON));
  assert.equal((await send("agreement", { agree: true, version: 2, page: "/", locale: "uz" }, { cookie: home })).status, 200);
  const before = await kept();
  const guest = `${SESSION_COOKIE}=${issueSession(ticketIn(await send("auth/telegram", fromTelegram(account))), NOON, secret)}`;
  assert.equal((await send("history", { action: "disable" }, { cookie: guest })).status, 200);
  assert.equal((await send("auth/logout", {}, { cookie: guest })).status, 200);
  await Promise.all(globalThis.afterAnswers);
  const after = await kept();
  assert.deepEqual([after.actions, after.visits, after.signIns], [before.actions, before.visits, before.signIns]);
  assert.equal(after.account.saving, false, "what the person asked for is done all the same");
  // With the tick the same is written down.
  assert.equal((await send("auth/logout", {}, { cookie: home })).status, 200);
  await Promise.all(globalThis.afterAnswers);
  assert.deepEqual((await kept()).actions.map(({ kind }) => kind), ["sign-out"]);
});

test("deleting the account erases the texts at once, and what the policy names 30 days later", async t => {
  const { account, database, send, read } = start(t);
  const { botUserKey } = await loadFile("src/modules/telegram/server/bot-account.ts");
  const bot = `site:telegram:${createHash("sha256").update(botToken).digest("hex").slice(0, 16)}:`;
  const remembered = Object.values(conversationKeys(botUserKey(account))).map(key => bot + key);
  for (const key of remembered) database.data.set(key, { value: "uz", until: Infinity });
  const ticket = newSession(account, NOON), cookie = cookieOf(ticket);
  assert.equal((await send("agreement", { agree: true, version: 2, page: "/", locale: "uz" }, { cookie })).status, 200);
  assert.equal((await send("history", { action: "save", kind: "check", id: "aaaaaaaa-1", data: "Toshkent" }, { cookie })).status, 200);
  assert.equal((await (await read("history", `${SESSION_COOKIE}=${issueSession(ticket, NOON, secret)}`)).json()).avatar, undefined, "a browser without the tick stores no picture for good");
  assert.ok((await (await read("history", cookie)).json()).avatar);
  const names = () => [...database.data].flatMap(([key, { value }]) => value && typeof value === "object" ? Object.keys(value).map(field => `${key} ${field}`) : [key]);
  const before = names().filter(name => /history|telegram/u.test(name));
  assert.ok(before.some(name => name.includes(":history:avatars ")) && remembered.every(key => before.includes(key)));

  const deleted = await send("account", { action: "delete", id: account }, { cookie });
  assert.deepEqual([deleted.status, await deleted.json()], [200, { signedIn: false }]);
  // The sign-out stays, and today's counters, which name the account by a keyed hash and end by themselves.
  const left = () => names().filter(name => !/^site:(?:requests:|ended-all:)/u.test(name));
  const kept = left();
  assert.ok(kept.length > 0 && kept.every(name => name.startsWith("site:people:")), String(kept));
  assert.deepEqual(kept.filter(name => /:people:accounts/u.test(name)), []);
  // Another tab that has not heard of it saves and records nothing any more.
  for (const late of [cookie, cookieOf(newSession(account, NOON + 1))]) {
    assert.notEqual((await send("history", { action: "save", kind: "check", id: "aaaaaaaa-2", data: "Buxoro" }, { cookie: late, server: "late" })).status, 200);
    assert.notEqual((await send("visit", { page: "/", locale: "uz" }, { cookie: late, server: "late" })).status, 200);
  }
  await Promise.all(globalThis.afterAnswers);
  assert.deepEqual(left(), kept);
  t.mock.timers.setTime(NOON + 30 * DAY - 1_000);
  assert.ok((await (await read("account", cookieOf(newSession(account, NOON + 30 * DAY - 2_000)), "later")).json()).erased);
  t.mock.timers.setTime(NOON + 30 * DAY + 1_000);
  assert.equal((await (await read("account", cookieOf(newSession(account, NOON + 30 * DAY)), "much later")).json()).erased, null);
  const { accountPanel } = await loadFile("src/modules/admin/server/accounts.ts");
  assert.deepEqual((await accountPanel().list()).accounts, [], "the admin's list is empty too");
  const { activityService } = await loadFile("src/modules/activity/server/activity.ts");
  assert.deepEqual(await activityService().records(account), { account: null, deleted: null, visits: [], actions: [], signIns: [] }, "and so is the page about this person");
  assert.deepEqual(left().filter(name => database.data.get(name.split(" ")[0]).until > Date.now()), [], "the database has thrown everything away by itself");
  assert.equal((await (await read("history", cookieOf(newSession(account, NOON - 1)), "second")).json()).signedIn, false, "signed out everywhere");
});

test("a check, a question and an upload are recorded for the account that they count for, and after the sign-out for nobody", async t => {
  const { account, database, send } = start(t);
  const { activityService } = await loadFile("src/modules/activity/server/activity.ts");
  await activityService().agree({ id: account });
  const cookie = cookieOf(newSession(account, NOON - 3_600_000));
  const file = new FormData();
  file.append("file", new File(["Toshkent"], "matn.txt", { type: "text/plain" }));
  const useAll = async () => {
    for (const [address, body] of [
      ["analyze", { text: "Samarqand shahri O\u2018zbekistonda joylashgan.", locale: "uz" }],
      ["chat", { messages: [{ role: "user", content: "Is there a limit on checks?" }], locale: "en" }],
      ["extract", file],
    ]) assert.equal((await send(address, body, { cookie })).status, 200, address);
  };
  /** How often the database was asked to record something since the last look, and what the account has in the end. */
  const recorded = async () => {
    await Promise.all(globalThis.afterAnswers);
    const asked = database.commands.filter(([command, script]) => command === "EVAL" && script.startsWith("rufact-activity-record")).length;
    const kinds = (await activityService().records(account)).actions.map(({ kind }) => kind).sort();
    database.commands.length = 0;
    return [asked, kinds];
  };
  await useAll();
  assert.deepEqual(await recorded(), [3, ["chat", "check", "upload"]]);
  await send("auth/logout", {}, { cookie });
  assert.deepEqual(await recorded(), [1, ["chat", "check", "sign-out", "upload"]]);
  await useAll();
  assert.deepEqual(await recorded(), [0, ["chat", "check", "sign-out", "upload"]]);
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
