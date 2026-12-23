import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { isTelegramUserId } from "#src/shared/telegram-identity.ts";

/** The ordinary sign-in lasts 400 days. The panel asks for a fresh one, and only for half a day. */
export const ADMIN_SESSION_SECONDS = 12 * 60 * 60;
/** Longer than Telegram's signed data is accepted, so the same data can never open the panel twice. */
const LOGIN_MEMORY_SECONDS = 15 * 60;
const VERSION = "a1";

export interface AdminSessionStore {
  /** False when the same signed Telegram data was used before. */
  claimLogin(login: string, seconds: number): Promise<boolean>;
  /** Takes the place of the admin's earlier session. */
  open(admin: number, session: string, seconds: number): Promise<void>;
  /** The admin's open session, or null. */
  sessionOf(admin: number): Promise<string | null>;
  close(admin: number): Promise<void>;
}

export interface AdminTicket { id: number; session: string }
export type AdminSessions = ReturnType<typeof createAdminSessions>;

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

/**
 * Admin sessions. The cookie carries a random number under its own signature key, and the server remembers one session
 * for each admin. So the panel is open in one browser at a time: a new confirmation closes the earlier session, and
 * signing out there ends it for every copy of the cookie, not only when the cookie runs out.
 */
export function createAdminSessions({ store, secret, now }: { store: AdminSessionStore; secret: string; now: () => number }) {
  const key = Buffer.from(hkdfSync("sha256", secret, "", "rufact-admin-session-v1", 32));
  const sign = (body: string) => createHmac("sha256", key).update(body, "utf8").digest("base64url");

  /** Signature and time only. It asks no database, so invented cookies cost nothing. */
  function read(token: unknown): AdminTicket | null {
    if (typeof token !== "string" || token.length > 200) return null;
    const parts = token.split(".");
    if (parts.length !== 5 || parts[0] !== VERSION || !/^\d{1,16}$/u.test(parts[1]) || !/^\d{1,12}$/u.test(parts[2])) return null;
    const expected = Buffer.from(sign(parts.slice(0, 4).join(".")));
    const given = Buffer.from(parts[4]);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    const id = Number(parts[1]);
    return isTelegramUserId(id) && Number(parts[2]) * 1000 > now() ? { id, session: digest(parts[3]) } : null;
  }

  return {
    read,
    /** A new cookie value, or null when this Telegram sign-in has already been used. */
    async open(admin: number, loginHash: string): Promise<string | null> {
      if (!await store.claimLogin(digest(loginHash), LOGIN_MEMORY_SECONDS)) return null;
      const session = randomBytes(24).toString("base64url");
      await store.open(admin, digest(session), ADMIN_SESSION_SECONDS);
      const body = `${VERSION}.${admin}.${Math.floor(now() / 1000) + ADMIN_SESSION_SECONDS}.${session}`;
      return `${body}.${sign(body)}`;
    },
    async isOpen(ticket: AdminTicket): Promise<boolean> {
      return await store.sessionOf(ticket.id) === ticket.session;
    },
    /** Whoever kept a copy of a replaced cookie must not be able to close the panel that replaced it. */
    async close(token: unknown): Promise<void> {
      const ticket = read(token);
      if (ticket && await store.sessionOf(ticket.id) === ticket.session) await store.close(ticket.id);
    },
  };
}
