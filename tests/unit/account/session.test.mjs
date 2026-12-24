import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import {
  issueSession, newSession, readSession, readCookie, readTicket, sessionCookieHeader, sessionNeedsRenewal, telegramSession,
  verifyTelegramLogin, withoutSession,
} from "#src/modules/account/server/session.ts";
import { isFreshSession, LOGIN_MAX_AGE_SECONDS, SESSION_MAX_AGE_SECONDS } from "#src/modules/account/domain/session-ticket.ts";
import { handleTelegramSignIn } from "#src/modules/account/server/sign-in-http.ts";
import { rateLimitTelegramRequest } from "#src/platform/rate-limit.ts";

const secret = "s".repeat(40);
const NOW = 1_800_000_000_000;
const botToken = "123456789:" + "a".repeat(35);

function signedLogin(fields, token = botToken) {
  const check = Object.keys(fields).sort().map(k => `${k}=${fields[k]}`).join("\n");
  const key = createHash("sha256").update(token).digest();
  return { ...fields, hash: createHmac("sha256", key).update(check).digest("hex") };
}

const loginOf = (id, secondsAgo = 10) => signedLogin({ id, first_name: "A", auth_date: Math.floor(NOW / 1000) - secondsAgo });

test("session round-trips and rejects tampering, expiry and wrong secret", () => {
  const ticket = newSession(777, NOW);
  const token = issueSession(ticket, NOW, secret);
  assert.equal(readSession(token, NOW + 1000, secret), 777);
  assert.deepEqual(readTicket(token, NOW + 1000, secret), ticket);
  const parts = token.split(".");
  assert.equal(parts.length, 6);
  const forged = [[1, "778"], [2, String(Number(parts[2]) + 99999)], [3, String(Number(parts[3]) + 99999)], [4, newSession(777, NOW).number]];
  for (const [index, value] of forged) assert.equal(readTicket(parts.with(index, value).join("."), NOW, secret), null, `part ${index}`);
  assert.equal(readSession(token, NOW + (SESSION_MAX_AGE_SECONDS + 1) * 1000, secret), null);
  assert.equal(readSession(token, NOW, "t".repeat(40)), null);
  assert.equal(readSession(token, NOW, null), null);
  assert.equal(readSession("garbage", NOW, secret), null);
  assert.equal(readSession(undefined, NOW, secret), null);
  assert.equal(readSession(token + "x", NOW, secret), null);
  for (const wrong of [{ id: 0 }, { id: 1.5 }, { number: "short" }, { number: "a.b".padEnd(22, "x") }, { started: NaN }]) {
    assert.throws(() => issueSession({ ...ticket, ...wrong }, NOW, secret));
  }
});

/** A cookie as the site wrote it before sign-ins had numbers. */
function oldCookie(id, writtenAt) {
  const body = `v1.${id}.${Math.floor(writtenAt / 1000) + SESSION_MAX_AGE_SECONDS}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}

test("a cookie from before the numbers still signs in, and the exchange stays the same sign-in", () => {
  const token = oldCookie(777, NOW);
  const ticket = readTicket(token, NOW, secret);
  assert.equal(readSession(token, NOW, secret), 777);
  assert.equal(isFreshSession(ticket, NOW), false, "it never counts as just confirmed, however new it is");
  assert.ok(ticket.started < NOW && ticket.started > NOW - 2 * LOGIN_MAX_AGE_SECONDS * 1000);
  assert.deepEqual(readTicket(token, NOW + 5_000, secret), ticket);
  assert.equal(readTicket(token.replace(".777.", ".778."), NOW, secret), null);
  assert.ok(sessionNeedsRenewal(token, NOW), "it is exchanged at the first visit");
  const exchanged = issueSession(ticket, NOW + 86_400_000, secret);
  assert.deepEqual(readTicket(exchanged, NOW + 86_400_000, secret), ticket, "ending the number ends the old copy as well");
  assert.equal(sessionNeedsRenewal(exchanged, NOW + 86_400_000), false);
  assert.ok(sessionNeedsRenewal(exchanged, NOW + 3 * 86_400_000));
  // The two forms cannot be turned into each other.
  assert.equal(readTicket(exchanged.replace("v2.", "v1."), NOW, secret), null);
  assert.equal(readTicket(token.replace("v1.", "v2."), NOW, secret), null);
});

test("the same signed data from Telegram is always the same sign-in, and it stays fresh for ten minutes", () => {
  const login = loginOf(42), again = loginOf(42, 9);
  const ticket = telegramSession(42, login, secret);
  assert.deepEqual(telegramSession(42, login, secret), ticket);
  assert.notEqual(telegramSession(42, again, secret).number, ticket.number);
  assert.ok(!login.hash.includes(ticket.number), "the number does not repeat the signature");
  assert.equal(isFreshSession(ticket, NOW), true);
  assert.equal(isFreshSession(ticket, NOW + LOGIN_MAX_AGE_SECONDS * 1000), false);
  const renewed = readTicket(issueSession(ticket, NOW + 3_600_000, secret), NOW + 3_600_000, secret);
  assert.equal(isFreshSession(renewed, NOW + 3_600_000), false, "renewing the cookie does not make it fresh");
});

test("a request can go on without its sign-in, even after its body was read", async () => {
  const request = new Request("https://rufact.example/api/analyze", {
    method: "POST", body: "{}", headers: { cookie: "a=1; rufact_session=tok; rufact_sessions=2", "x-forwarded-for": "203.0.113.7" },
  });
  await request.text();
  const visitor = withoutSession(request);
  assert.equal(visitor.headers.get("cookie"), "a=1; rufact_sessions=2");
  assert.equal(visitor.headers.get("x-forwarded-for"), "203.0.113.7");
  assert.equal(withoutSession(new Request("https://rufact.example/", { headers: { cookie: "rufact_session=tok" } })).headers.get("cookie"), null);

  const unread = withoutSession(new Request("https://rufact.example/api/v2/check", { method: "POST", body: "words", headers: { cookie: "rufact_session=tok" } }));
  assert.deepEqual([unread.method, unread.headers.get("cookie"), await unread.text()], ["POST", null, "words"], "a body that nobody has read stays");

  // Next.js hands some routes the request in such a wrapping, and that cannot be copied.
  const wrapped = new Proxy(new Request("https://rufact.example/api/v2/check", { method: "POST", body: "words", headers: { cookie: "a=1; rufact_session=tok" } }), {
    get(target, name) { const value = Reflect.get(target, name, target); return typeof value === "function" ? value.bind(target) : value; },
  });
  const copy = withoutSession(wrapped);
  assert.deepEqual([copy.method, copy.headers.get("cookie"), await copy.text()], ["POST", "a=1", "words"]);
});

test("cookie parsing and flags", () => {
  assert.equal(readCookie("a=1; rufact_session=tok; b=2", "rufact_session"), "tok");
  assert.equal(readCookie(null, "x"), null);
  assert.equal(readCookie("xrufact_session=bad", "rufact_session"), null);
  const header = sessionCookieHeader("tok");
  for (const flag of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) assert.ok(header.includes(flag));
});

test("Telegram login is accepted only when signed by this bot and fresh", () => {
  const nowSec = Math.floor(NOW / 1000);
  const good = signedLogin({ id: 42, first_name: "A", auth_date: nowSec - 10 });
  assert.equal(verifyTelegramLogin(good, botToken, NOW), 42);
  assert.equal(verifyTelegramLogin(good, "123456789:" + "b".repeat(35), NOW), null);
  assert.equal(verifyTelegramLogin({ ...good, id: 43 }, botToken, NOW), null);
  assert.equal(verifyTelegramLogin({ ...good, extra: "x" }, botToken, NOW), null);
  const stale = signedLogin({ id: 42, auth_date: nowSec - LOGIN_MAX_AGE_SECONDS - 5 });
  assert.equal(verifyTelegramLogin(stale, botToken, NOW), null);
  const future = signedLogin({ id: 42, auth_date: nowSec + 3600 });
  assert.equal(verifyTelegramLogin(future, botToken, NOW), null);
  assert.equal(verifyTelegramLogin({ ...good, hash: "0".repeat(64) }, botToken, NOW), null);
  assert.equal(verifyTelegramLogin({ ...good, hash: "short" }, botToken, NOW), null);
  assert.equal(verifyTelegramLogin(null, botToken, NOW), null);
  assert.equal(verifyTelegramLogin([good], botToken, NOW), null);
  assert.equal(verifyTelegramLogin({ ...good, nested: {} }, botToken, NOW), null);
  assert.equal(verifyTelegramLogin(signedLogin({ id: 42, auth_date: nowSec, x: "" }), botToken, NOW), null);
  assert.equal(verifyTelegramLogin(signedLogin({ id: 42, auth_date: nowSec, first_name: "A\nid=7" }), botToken, NOW), null);
  assert.equal(verifyTelegramLogin(signedLogin({ id: -5, auth_date: nowSec }), botToken, NOW), null);
});

// ---------- The sign-in route ----------
const SITE = "https://rufact.example";
const always = async () => ({ allowed: true, configured: true });
function signIn(body, { headers = {}, ...deps } = {}) {
  const request = new Request(`${SITE}/api/auth/telegram`, {
    method: "POST", headers: { host: "rufact.example", origin: SITE, "sec-fetch-site": "same-origin", ...headers }, duplex: "half",
    body: typeof body === "string" || body instanceof ReadableStream ? body : JSON.stringify(body),
  });
  return handleTelegramSignIn(request, { botToken, secret, today: async () => true, limit: always, adminCookie: async () => null, isEnded: async () => false, replaced: async () => {}, agree: async () => "recorded", now: () => NOW, secure: true, ...deps });
}

test("a correct sign-in sets the session cookie, and the admin's second one only when there is one", async () => {
  const plain = await signIn(loginOf(42));
  assert.equal(plain.status, 200);
  assert.deepEqual(await plain.json(), { ok: true });
  assert.equal(plain.headers.get("cache-control"), "private, no-store");
  const [cookie, ...others] = plain.headers.getSetCookie();
  assert.equal(others.length, 0);
  assert.equal(readSession(readCookie(cookie.split(";")[0], "rufact_session"), NOW, secret), 42);
  assert.match(cookie, /; HttpOnly; SameSite=Lax; Secure$/u);
  assert.doesNotMatch((await signIn(loginOf(42), { secure: false })).headers.getSetCookie()[0], /Secure/u);

  const login = loginOf(42), asked = [];
  const admin = await signIn(login, { adminCookie: async (...question) => { asked.push(question); return "rufact_admin=a1"; } });
  assert.deepEqual(asked, [[42, login.hash]]);
  assert.deepEqual(admin.headers.getSetCookie().map(value => value.split("=")[0]), ["rufact_session", "rufact_admin"]);
});

test("a sign-in that was ended cannot be repeated with the same data, and a new one replaces the browser's old one", async () => {
  const login = loginOf(42);
  const ticket = telegramSession(42, login, secret);
  const asked = [];
  const refused = await signIn(login, { isEnded: async found => { asked.push(found); return true; }, adminCookie: () => assert.fail("asked for an ended sign-in") });
  assert.deepEqual([refused.status, refused.headers.getSetCookie(), asked], [401, [], [ticket]]);
  const silent = await signIn(login, { isEnded: async () => { throw new Error("silent"); } });
  assert.deepEqual([silent.status, silent.headers.getSetCookie()], [503, []]);

  const replaced = [];
  const before = newSession(43, NOW - 1_000);
  const withCookie = (value, deps) => signIn(login, { headers: { cookie: `rufact_session=${value}` }, replaced: async old => { replaced.push(old); }, ...deps });
  assert.equal((await withCookie(issueSession(before, NOW, secret))).status, 200);
  assert.deepEqual(replaced, [before], "whoever it belonged to");
  await withCookie(issueSession(ticket, NOW, secret));
  await withCookie("made-up");
  assert.equal(replaced.length, 1, "sending the same data twice does not end the sign-in it has just made");
  assert.equal((await withCookie(issueSession(before, NOW, secret), { replaced: async () => { throw new Error("silent"); } })).status, 200);
});

const cookiesOf = async (deps, ...before) => (await signIn(loginOf(42), { headers: { cookie: before.join("; ") }, ...deps })).headers.getSetCookie().map(value => value.split(";")[0]);

test("an account agrees only in a browser where the box was ticked, with the name that Telegram signed", async () => {
  const told = [];
  const agree = async (...said) => { told.push(said); return "recorded"; };
  const ticked = { headers: { cookie: "theme=dark; rufact_agreed=2" }, agree };
  const login = signedLogin({ id: 42, first_name: "Dil\u202Enoza  K", username: "dilnoza", last_name: "Surname", photo_url: "https://t.me/i/x.jpg", auth_date: Math.floor(NOW / 1000) });
  for (const cookie of ["", "rufact_agreed=1", "rufact_agreed=", "rufact_agreed=22", "xrufact_agreed=2", "rufact_visits=2"]) {
    assert.equal((await signIn(login, { ...ticked, headers: { cookie } })).status, 200, "signing in itself needs no tick: it is the way to see and to delete");
  }
  assert.deepEqual(told, []);
  assert.equal((await signIn(login, ticked)).status, 200);
  assert.deepEqual(told, [[telegramSession(42, login, secret), { id: 42, name: "Dil noza K", username: "dilnoza" }, false]], "nothing but the ID, the first name and the @username");
  await signIn(signedLogin({ id: 42, auth_date: Math.floor(NOW / 1000) }), ticked);
  assert.deepEqual(told[1][1], { id: 42 });
  await signIn({ ...login, id: 43 }, ticked);
  await signIn(login, { ...ticked, isEnded: async () => true });
  await signIn(login, { ...ticked, limit: async () => ({ allowed: false, configured: true }) });
  assert.equal(told.length, 2, "a refused sign-in agrees to nothing");
  // Only a tick made for this very sign-in speaks for the account, and Telegram's signature does not cover it.
  for (const [ticked, counts] of [[true, true], [false, false], ["true", false], [1, false], [null, false]]) {
    assert.equal((await signIn({ ...login, ticked }, { agree, headers: { cookie: "rufact_agreed=2" } })).status, 200);
    assert.equal(told.at(-1)[2], counts, String(ticked));
  }
  const before = told.length;
  assert.equal((await signIn({ ...login, ticked: true }, { agree })).status, 200);
  assert.equal(told.length, before, "without the cookie the word of the page is not enough");
});

test("when the agreement cannot be stored, nobody is signed in and the browser's old sign-in goes on", async () => {
  const answer = await signIn(loginOf(42), {
    headers: { cookie: `rufact_agreed=2; rufact_session=${issueSession(newSession(43, NOW), NOW, secret)}` }, agree: async () => { throw new Error("silent"); },
    replaced: () => assert.fail("ended the old sign-in"), adminCookie: () => assert.fail("opened the panel"),
  });
  assert.deepEqual([answer.status, answer.headers.getSetCookie()], [503, []]);
});

test("the mark for visits follows the account that has just agreed, never the browser", async () => {
  assert.deepEqual((await cookiesOf({}, "rufact_agreed=2")).slice(1), ["rufact_visits=2"]);
  assert.deepEqual((await cookiesOf({ agree: async () => "unrecorded" }, "rufact_agreed=2")).slice(1), [], "no room for another account");
  assert.deepEqual((await cookiesOf({ agree: async () => "unrecorded" }, "rufact_agreed=2", "rufact_visits=2")).slice(1), ["rufact_visits="]);
  // An older tick in this browser does not speak for an account that has not agreed.
  assert.deepEqual((await cookiesOf({ agree: async () => "ask" }, "rufact_agreed=2")).slice(1), ["rufact_agreed="]);
  assert.deepEqual((await cookiesOf({ agree: async () => "ask" }, "rufact_agreed=2", "rufact_visits=2")).slice(1), ["rufact_agreed=", "rufact_visits="]);
  // Without the tick the account may be somebody else's, or may not have agreed.
  for (const before of [["rufact_visits=2"], ["rufact_agreed=1", "rufact_visits=1"], [`rufact_session=${issueSession(newSession(42, NOW), NOW, secret)}`, "rufact_visits=2"]]) {
    assert.deepEqual((await cookiesOf({}, ...before)).slice(1), ["rufact_visits="]);
  }
  assert.equal((await cookiesOf({})).length, 1);
});

test("a refused sign-in sets no cookie and never asks about the admin", async () => {
  const large = JSON.stringify({ ...loginOf(42), first_name: "A".repeat(4_000) });
  const undeclared = () => new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(large)); controller.close(); } });
  const answers = [
    [403, signIn(loginOf(42), { headers: { origin: "https://elsewhere.example" } })],
    [403, signIn(loginOf(42), { headers: { "sec-fetch-site": "cross-site" } })],
    [503, signIn(loginOf(42), { botToken: undefined })],
    [503, signIn(loginOf(42), { secret: null })],
    [413, signIn(large)],
    [413, signIn(undeclared())],
    [400, signIn("")],
    [400, signIn("{")],
    ...["null", "[]", "42", "{}"].map(body => [401, signIn(body)]),
    [401, signIn({ ...loginOf(42), hash: "0".repeat(64) })],
    [401, signIn({ ...loginOf(42), id: 43 })],
    [401, signIn(loginOf(42, LOGIN_MAX_AGE_SECONDS + 5))],
    [503, signIn(loginOf(42), { limit: async () => ({ allowed: false, configured: false }) })],
    [429, signIn(loginOf(42), { limit: async () => ({ allowed: false, configured: true }) })],
    [429, signIn(loginOf(42), { today: async () => false, limit: () => assert.fail("asked although the day is used up") })],
    [503, signIn(loginOf(42), { today: async () => { throw new Error("silent"); } })],
  ];
  for (const [index, [status, pending]] of answers.entries()) {
    const answer = await pending;
    assert.equal(answer.status, status, `case ${index}`);
    assert.deepEqual(answer.headers.getSetCookie(), [], `case ${index}`);
    assert.equal(answer.headers.get("cache-control"), "private, no-store");
  }
  await signIn({}, { adminCookie: () => assert.fail("asked before the signature was checked") });
  await signIn(loginOf(42), { limit: async () => ({ allowed: false, configured: true }), adminCookie: () => assert.fail("asked although the limit is reached") });
});

test("nobody can use up the sign-ins of others", async t => {
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN", "NODE_ENV"]) {
    const before = process.env[name];
    delete process.env[name];
    t.after(() => { if (before !== undefined) process.env[name] = before; });
  }
  const counted = [];
  const limit = account => { counted.push(account); return rateLimitTelegramRequest(account); };
  for (let count = 0; count < 150; count += 1) assert.equal((await signIn({ ...loginOf(42), hash: "0".repeat(64) }, { limit })).status, 401);
  assert.deepEqual(counted, [], "made-up requests are not counted at all, so they cost no database command");

  const again = [];
  for (let count = 0; count < 12; count += 1) again.push((await signIn(loginOf(42, count), { limit })).status);
  assert.deepEqual(again, [...Array(10).fill(200), 429, 429], "one account is slowed down");
  assert.equal((await signIn(loginOf(43), { limit })).status, 200, "the next one signs in from the same address");
  assert.ok(counted.every(account => /^[0-9a-f]{64}$/u.test(account)), "the database gets a keyed hash, never the Telegram ID");
  assert.equal(new Set(counted).size, 2);
});

test("sign-in completes by itself only with this browser's own code, once and in time", async () => {
  const { markSignInStarted, takeSignInStarted, SIGN_IN_WINDOW_MS } = await import("#src/modules/account/client/sign-in-start.ts");
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  assert.equal(takeSignInStarted(storage, "mine", 1_000), null);
  markSignInStarted(storage, "mine", 1_000);
  assert.equal(takeSignInStarted(storage, null, 2_000), null);
  assert.equal(takeSignInStarted(storage, "somebody-else", 2_000), null);
  assert.deepEqual(takeSignInStarted(storage, "mine", 2_000), { purpose: "", ticked: false });
  for (const start of [{ purpose: "confirm", ticked: false }, { purpose: "", ticked: true }]) {
    markSignInStarted(storage, "again", 2_000, start);
    assert.deepEqual(takeSignInStarted(storage, "again", 2_000), start);
    assert.equal(takeSignInStarted(storage, "again", 2_000), null, "once");
  }
  markSignInStarted(storage, "mine", 1_000);
  assert.equal(takeSignInStarted(storage, "mine", 1_001 + SIGN_IN_WINDOW_MS), null);
});
