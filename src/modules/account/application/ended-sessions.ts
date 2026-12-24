import { createHash, createHmac } from "node:crypto";
import type { SessionTicket } from "../server/session.ts";

/** Every sign-in of an account confirmed until `at` (in milliseconds) has ended, except the kept one. */
export interface EndedAll { at: number; kept: string | null }

/** Sign-ins and accounts reach the store only as hashes. */
export interface EndedSessionStore {
  state(session: string, account: string): Promise<{ ended: boolean; all: EndedAll | null }>;
  end(session: string): Promise<void>;
  /** False, without ending anything, when the kept one had already ended itself. */
  endAll(account: string, now: number, kept: { session: string; started: number } | null): Promise<boolean>;
}

export const endedWithAll = (all: EndedAll | null, session: string, started: number) => all !== null && started <= all.at && session !== all.kept;

/** Names a sign-in in the database and in lists. Whoever knows only this can neither sign in nor learn the number. */
export const sessionKey = (number: string) => createHash("sha256").update(number, "utf8").digest("base64url");

/**
 * Sign-ins that no longer count although their cookie is still signed correctly. Only endings are stored, so nobody has to
 * be written down for being signed in, and a lost database signs nobody out. One ended sign-in is a hash of its random
 * number and nothing else: it names no account and no time.
 */
export function createEndedSessions({ store, secret, now }: { store: EndedSessionStore; secret: string; now: () => number }) {
  const account = (id: number) => createHmac("sha256", secret).update(`ended-sign-ins:${id}`, "utf8").digest("base64url");
  return {
    async isEnded({ id, number, started }: SessionTicket) {
      const session = sessionKey(number);
      const { ended, all } = await store.state(session, account(id));
      return ended || endedWithAll(all, session, started);
    },
    end: (session: string) => store.end(session),
    /**
     * Ask for a fresh confirmation first. The number stays the same, so an older copy of this browser's cookie would stay
     * signed in as well; a confirmation through Telegram gives a new number that no older copy has.
     */
    endOthers: ({ id, number, started }: SessionTicket) => store.endAll(account(id), now(), { session: sessionKey(number), started }),
    async endAll(id: number) { await store.endAll(account(id), now(), null); },
  };
}

export type EndedSessions = ReturnType<typeof createEndedSessions>;
