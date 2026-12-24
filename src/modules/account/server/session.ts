import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Signed session for a Telegram user. The cookie carries only the numeric Telegram id, an expiry, and the time and number
 * of this sign-in, all covered by an HMAC under SESSION_SECRET. It is never a plan: the plan is looked up server-side.
 *
 * The signature alone does not say that the person is still signed in, because a sign-in can be ended from elsewhere.
 * Ask `currentSession` in `current-session.ts` for that.
 */
export const SESSION_COOKIE = "rufact_session";
/** As long as browsers allow a cookie to live. Each visit to the account page starts the count again. */
export const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
/** The data is used the moment the bot's button is pressed, so it is accepted only briefly. */
export const LOGIN_MAX_AGE_SECONDS = 10 * 60;

export function sessionSecret(env: Record<string, string | undefined> = process.env): string | null {
  const value = env.SESSION_SECRET?.trim();
  return value && value.length >= 32 ? value : null;
}

const isUserId = (value: number) => Number.isSafeInteger(value) && value > 0 && value < 2 ** 52;

function mac(secret: string, body: string) {
  return createHmac("sha256", secret).update(body, "utf8").digest("base64url");
}

/** One sign-in in one browser. A renewed cookie keeps both the time and the number, so renewing never undoes an ending. */
export interface SessionTicket {
  id: number;
  /** When Telegram confirmed the sign-in, in milliseconds. */
  started: number;
  /** Names the sign-in, so that it can be listed and ended. Not a secret: without the signature it opens nothing. */
  number: string;
}

const NUMBER_CHARS = 22;
export const isSessionNumber = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{22}$/u.test(value);

/** The same signed data from Telegram always gives the same number, so it cannot bring an ended sign-in back. */
export function telegramSession(userId: number, login: { hash: string; auth_date: unknown }, secret: string): SessionTicket {
  return { id: userId, started: Number(login.auth_date) * 1000, number: mac(secret, `sign-in:${login.hash}`).slice(0, NUMBER_CHARS) };
}

export const newSession = (userId: number, now: number): SessionTicket => ({ id: userId, started: now, number: randomBytes(16).toString("base64url") });

/** True while the person has only just confirmed through Telegram. A copied cookie gets old, so it cannot do what asks for this. */
export const isFreshSession = (ticket: SessionTicket, now: number) => now - ticket.started <= LOGIN_MAX_AGE_SECONDS * 1000;

export function issueSession({ id, started, number }: SessionTicket, now: number, secret: string): string {
  if (!isUserId(id) || !isSessionNumber(number) || !(started > 0)) throw new Error("Invalid session");
  const body = `v2.${id}.${Math.floor(now / 1000) + SESSION_MAX_AGE_SECONDS}.${Math.floor(started / 1000)}.${number}`;
  return `${body}.${mac(secret, body)}`;
}

/** What a valid, unexpired cookie says, or null. Cookies from before sign-ins had numbers get one that follows from the cookie. */
export function readTicket(token: unknown, now: number, secret: string | null): SessionTicket | null {
  if (!secret || typeof token !== "string" || token.length > 200) return null;
  const parts = token.split(".");
  const [version, id, expiry, started, number] = parts;
  const old = version === "v1" && parts.length === 4;
  if (!old && !(version === "v2" && parts.length === 6 && /^\d{1,12}$/u.test(started) && isSessionNumber(number))) return null;
  if (!/^\d{1,16}$/u.test(id) || !/^\d{1,12}$/u.test(expiry)) return null;
  const expected = Buffer.from(mac(secret, parts.slice(0, -1).join(".")));
  const given = Buffer.from(parts.at(-1)!);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (!isUserId(Number(id)) || Number(expiry) * 1000 <= now) return null;
  // An old cookie does not say when Telegram confirmed, only when it was written, so it must never count as just confirmed.
  return old
    ? { id: Number(id), started: (Number(expiry) - SESSION_MAX_AGE_SECONDS - LOGIN_MAX_AGE_SECONDS - 1) * 1000, number: createHash("sha256").update(token, "utf8").digest("base64url").slice(0, NUMBER_CHARS) }
    : { id: Number(id), started: Number(started) * 1000, number };
}

/** Returns the Telegram id of a valid, unexpired session, or null. It does not know whether the sign-in was ended. */
export function readSession(token: unknown, now: number, secret: string | null): number | null {
  return readTicket(token, now, secret)?.id ?? null;
}

/** True for a cookie written more than a day ago or in the old form. Call only with a token that readTicket accepted. */
export function sessionNeedsRenewal(token: string, now: number) {
  return token.startsWith("v1.") || Number(token.split(".")[2]) * 1000 - now < (SESSION_MAX_AGE_SECONDS - 24 * 60 * 60) * 1000;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/**
 * The same visitor without the sign-in, and without the body when it has been read by then. For code that looks only at
 * the signature of the cookie and would take somebody whose sign-in was ended for signed in.
 */
export function withoutSession(request: Request): Request {
  const headers = new Headers(request.headers);
  const others = (headers.get("cookie") ?? "").split(";").filter(part => part.split("=", 1)[0].trim() !== SESSION_COOKIE).join(";").trim();
  if (others) headers.set("cookie", others); else headers.delete("cookie");
  return new Request(request.bodyUsed ? request.url : request, { headers });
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
  if (!isUserId(id)) return null;
  if (!Number.isSafeInteger(authDate) || authDate > Math.floor(now / 1000) + 60 || Math.floor(now / 1000) - authDate > LOGIN_MAX_AGE_SECONDS) return null;
  return id;
}
