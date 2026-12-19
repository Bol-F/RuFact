import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed session for a Telegram user. The cookie carries only the numeric Telegram id and an expiry,
 * both covered by an HMAC under SESSION_SECRET. It is never a plan: the plan is looked up server-side.
 */
export const SESSION_COOKIE = "rufact_session";
/** As long as browsers allow a cookie to live. Each visit to the account page starts the count again. */
export const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
/** The data is used the moment the bot's button is pressed, so it is accepted only briefly. */
export const LOGIN_MAX_AGE_SECONDS = 10 * 60;

const VERSION = "v1";

export function sessionSecret(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.SESSION_SECRET?.trim();
  return value && value.length >= 32 ? value : null;
}

function mac(secret: string, body: string) {
  return createHmac("sha256", secret).update(body, "utf8").digest("base64url");
}

export function issueSession(userId: number, now: number, secret: string): string {
  if (!Number.isSafeInteger(userId) || userId <= 0 || userId >= 2 ** 52) throw new Error("Invalid user id");
  const body = `${VERSION}.${userId}.${Math.floor(now / 1000) + SESSION_MAX_AGE_SECONDS}`;
  return `${body}.${mac(secret, body)}`;
}

/** Returns the Telegram id of a valid, unexpired session, or null. */
export function readSession(token: unknown, now: number, secret: string | null): number | null {
  if (!secret || typeof token !== "string" || token.length > 200) return null;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION || !/^\d{1,16}$/u.test(parts[1]) || !/^\d{1,12}$/u.test(parts[2])) return null;
  const body = parts.slice(0, 3).join(".");
  const expected = Buffer.from(mac(secret, body));
  const given = Buffer.from(parts[3]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const userId = Number(parts[1]);
  if (!Number.isSafeInteger(userId) || userId <= 0 || userId >= 2 ** 52 || Number(parts[2]) * 1000 <= now) return null;
  return userId;
}

/** True for a session issued more than a day ago. Call only with a token that readSession accepted. */
export function sessionNeedsRenewal(token: string, now: number) {
  return Number(token.split(".")[2]) * 1000 - now < (SESSION_MAX_AGE_SECONDS - 24 * 60 * 60) * 1000;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

export function sessionCookieHeader(token: string, secure = true): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function clearedSessionCookieHeader(secure = true): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/**
 * Verifies Telegram Login Widget data: hash = HMAC_SHA256(data_check_string, SHA256(bot_token)).
 * Returns the user id only for fresh, correctly signed data.
 */
export function verifyTelegramLogin(data: unknown, botToken: string, now: number): number | null {
  if (!data || typeof data !== "object" || Array.isArray(data) || !botToken) return null;
  const record = data as Record<string, unknown>;
  const { hash, ...rest } = record;
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/u.test(hash)) return null;
  const entries: string[] = [];
  // Only the Login Widget's own fields; no newline in any value (it would let one signed string be re-split).
  const allowed = new Set(["id", "first_name", "last_name", "username", "photo_url", "auth_date"]);
  for (const key of Object.keys(rest).sort()) {
    const value = rest[key];
    if (!allowed.has(key)) return null;
    if (typeof value !== "string" && typeof value !== "number") return null;
    if (/[\r\n]/u.test(String(value))) return null;
    entries.push(`${key}=${value}`);
  }
  if (!/^\d{1,16}$/u.test(String(rest.id)) || !/^\d{1,12}$/u.test(String(rest.auth_date))) return null;
  const key = createHash("sha256").update(botToken, "utf8").digest();
  const expected = Buffer.from(createHmac("sha256", key).update(entries.join("\n"), "utf8").digest("hex"));
  const given = Buffer.from(hash);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const id = Number(rest.id);
  const authDate = Number(rest.auth_date);
  if (!Number.isSafeInteger(id) || id <= 0 || id >= 2 ** 52) return null;
  if (!Number.isSafeInteger(authDate) || authDate > Math.floor(now / 1000) + 60 || Math.floor(now / 1000) - authDate > LOGIN_MAX_AGE_SECONDS) return null;
  return id;
}
