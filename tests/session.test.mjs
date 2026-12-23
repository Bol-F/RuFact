import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import {
  issueSession, readSession, readCookie, sessionCookieHeader, verifyTelegramLogin, LOGIN_MAX_AGE_SECONDS, SESSION_MAX_AGE_SECONDS,
} from "#src/modules/account/server/session.ts";
import { handleTelegramSignIn } from "#src/modules/account/server/sign-in-http.ts";
import { rateLimitTelegramRequest } from "../lib/server/rate-limit.ts";

const secret = "s".repeat(40);
const NOW = 1_800_000_000_000;
const botToken = "123456789:" + "a".repeat(35);

function signedLogin(fields, token = botToken) {
  const check = Object.keys(fields).sort().map(k => `${k}=${fields[k]}`).join("\n");
  const key = createHash("sha256").update(token).digest();
  return { ...fields, hash: createHmac("sha256", key).update(check).digest("hex") };
}

test("session round-trips and rejects tampering, expiry and wrong secret", () => {
  const token = issueSession(777, NOW, secret);
  assert.equal(readSession(token, NOW + 1000, secret), 777);
  const [v, id, exp, mac] = token.split(".");
  assert.equal(readSession([v, "778", exp, mac].join("."), NOW, secret), null);
  assert.equal(readSession([v, id, String(Number(exp) + 99999), mac].join("."), NOW, secret), null);
  assert.equal(readSession(token, NOW + (SESSION_MAX_AGE_SECONDS + 1) * 1000, secret), null);
  assert.equal(readSession(token, NOW, "t".repeat(40)), null);
  assert.equal(readSession(token, NOW, null), null);
  assert.equal(readSession("garbage", NOW, secret), null);
  assert.equal(readSession(undefined, NOW, secret), null);
  assert.equal(readSession(token + "x", NOW, secret), null);
  assert.throws(() => issueSession(0, NOW, secret));
  assert.throws(() => issueSession(1.5, NOW, secret));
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
const loginOf = (id, secondsAgo = 10) => signedLogin({ id, first_name: "A", auth_date: Math.floor(NOW / 1000) - secondsAgo });
const always = async () => ({ allowed: true, configured: true });
function signIn(body, { headers = {}, ...deps } = {}) {
  const request = new Request(`${SITE}/api/auth/telegram`, {
    method: "POST", headers: { host: "rufact.example", origin: SITE, "sec-fetch-site": "same-origin", ...headers }, duplex: "half",
    body: typeof body === "string" || body instanceof ReadableStream ? body : JSON.stringify(body),
  });
  return handleTelegramSignIn(request, { botToken, secret, limit: always, adminCookie: async () => null, now: () => NOW, secure: true, ...deps });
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
  assert.equal(takeSignInStarted(storage, "mine", 1_000), false);
  markSignInStarted(storage, "mine", 1_000);
  assert.equal(takeSignInStarted(storage, null, 2_000), false);
  assert.equal(takeSignInStarted(storage, "somebody-else", 2_000), false);
  assert.equal(takeSignInStarted(storage, "mine", 2_000), true);
  assert.equal(takeSignInStarted(storage, "mine", 2_000), false);
  markSignInStarted(storage, "mine", 1_000);
  assert.equal(takeSignInStarted(storage, "mine", 1_001 + SIGN_IN_WINDOW_MS), false);
});
