import "server-only";

import { checkSession, signedTicket } from "#src/modules/account/server/current-session.ts";
import { readCookie, sessionSecret } from "#src/modules/account/server/session.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { adminAccess, type AdminAccess } from "../application/admin-access.ts";
import { ADMIN_SESSION_SECONDS, createAdminSessions } from "../application/admin-session.ts";
import { parseAdminIds } from "../domain/admin-ids.ts";
import { createMemoryAdminStore, createRedisAdminStore, type AdminStore } from "../infrastructure/admin-store.ts";

const ADMIN_COOKIE = "rufact_admin";
const cookie = (value: string, seconds: number) =>
  `${ADMIN_COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Strict${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

// The development server may load this file more than once; the memory has to be the same each time.
const shared = globalThis as typeof globalThis & { rufactAdminMemory?: AdminStore };

/** Null when there is no database. Development and the browser tests then use memory; in production the panel stays shut. */
export function adminStore(): AdminStore | null {
  const redis = sharedRedis();
  if (redis) return createRedisAdminStore(redis, keyNamespace());
  return process.env.NODE_ENV === "production" ? null : shared.rufactAdminMemory ??= createMemoryAdminStore();
}

function adminSessions(store: AdminStore | null) {
  const secret = sessionSecret();
  return store && secret ? createAdminSessions({ store, secret, now: Date.now }) : null;
}

/** The setting is read on every request: an ID removed from it loses the panel with the next deployment. */
export const isAdmin = (userId: number | null) => userId !== null && parseAdminIds(process.env.ADMIN_TELEGRAM_IDS).has(userId);

/** The one question every admin page and every admin route has to ask first. */
export function adminAccessFor(cookieHeader: string | null): Promise<AdminAccess> {
  return adminAccess({
    ticket: signedTicket(cookieHeader),
    check: checkSession,
    token: readCookie(cookieHeader, ADMIN_COOKIE),
    admins: parseAdminIds(process.env.ADMIN_TELEGRAM_IDS),
    sessions: adminSessions(adminStore()),
  });
}

/**
 * The second cookie, for an admin who has just signed in through Telegram; null for everybody else. The ordinary sign-in
 * must work even when the panel cannot open, so trouble here is not an error there.
 */
export async function adminCookieAfterSignIn(userId: number, loginHash: string): Promise<string | null> {
  const store = isAdmin(userId) ? adminStore() : null;
  const sessions = adminSessions(store);
  if (!store || !sessions) return null;
  try {
    const token = await sessions.open(userId, loginHash);
    if (!token) return null;
    await store.writeLog({ at: Date.now(), admin: userId, action: "sign-in" });
    return cookie(token, ADMIN_SESSION_SECONDS);
  } catch {
    // The admin only sees the question again, so the server's log has to say why.
    console.error("The admin session could not be stored.");
    return null;
  }
}

/** Closes this browser's panel on the server as well, so that a copied cookie stops working. Returns the header that clears the cookie, or null when there is none. */
export async function endAdminSession(cookieHeader: string | null): Promise<string | null> {
  const token = readCookie(cookieHeader, ADMIN_COOKIE);
  if (token === null) return null;
  await adminSessions(adminStore())?.close(token).catch(() => undefined);
  return cookie("", 0);
}
