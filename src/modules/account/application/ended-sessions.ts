import { createHash, createHmac } from "node:crypto";
import type { SessionTicket } from "../domain/session-ticket.ts";

/** Every sign-in of an account confirmed until `at` (in milliseconds) has ended, except the kept one. */
export interface EndedAll { at: number; kept: string | null }

/** Sign-ins and accounts reach the store only as hashes. */
export interface EndedSessionStore {
  /** The ones among these that ended one by one, and the last time that all of the account ended. */
  state(sessions: string[], account: string): Promise<{ ended: string[]; all: EndedAll | null }>;
  /** False when it had ended before. */
  end(session: string): Promise<boolean>;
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
  /** Leaves out the sign-ins of an account that no longer count. */
  async function stillOpen<T extends { session: string; started: number }>(id: number, signIns: T[]): Promise<T[]> {
    if (!signIns.length) return [];
    const { ended, all } = await store.state(signIns.map(({ session }) => session), account(id));
    return signIns.filter(({ session, started }) => !ended.includes(session) && !endedWithAll(all, session, started));
  }
  return {
    stillOpen,
    /** The numbers that still count, out of cookies of one account. One question, however many cookies there are. */
    async openNumbers(id: number, tickets: SessionTicket[]): Promise<Set<string>> {
      const signIns = new Map(tickets.map(({ number, started }) => [number, { number, started, session: sessionKey(number) }]));
      return new Set((await stillOpen(id, [...signIns.values()])).map(({ number }) => number));
    },
    isEnded: async ({ id, number, started }: SessionTicket) => !(await stillOpen(id, [{ session: sessionKey(number), started }])).length,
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
