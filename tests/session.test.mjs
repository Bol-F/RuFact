import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import test from "node:test";
import {
  issueSession, readSession, readCookie, sessionCookieHeader, verifyTelegramLogin, LOGIN_MAX_AGE_SECONDS, SESSION_MAX_AGE_SECONDS,
} from "#src/modules/account/server/session.ts";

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
