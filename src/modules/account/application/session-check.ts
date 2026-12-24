import type { SessionTicket } from "../server/session.ts";
import { sessionKey, type EndedSessions } from "./ended-sessions.ts";

/**
 * "in" is the only answer that lets anybody do something. "busy": too many requests with this sign-in. "silent": the
 * database did not say whether the sign-in was ended, so it counts as unknown.
 */
export type SignedIn = { state: "in"; ticket: SessionTicket } | { state: "out" | "busy" | "silent" };

/** What a route answers when nobody is known to be signed in. */
export const NOT_SIGNED_IN_STATUS = { out: 401, busy: 429, silent: 503 } as const;

const REMEMBERED = 1_000;

/**
 * Asks whether a correctly signed sign-in still counts. An ending is final, so this server remembers it: a cookie that was
 * ended could otherwise cost a database command with every request for as long as its signature is valid.
 */
export function createSessionCheck({ ended, allow }: { ended: () => EndedSessions | null; allow: (key: string) => boolean }) {
  const known = new Set<string>();
  function remember({ number }: SessionTicket) {
    if (known.size >= REMEMBERED) known.clear();
    known.add(number);
  }
  return {
    async check(ticket: SessionTicket | null): Promise<SignedIn> {
      if (!ticket || known.has(ticket.number)) return { state: "out" };
      // Counted for the sign-in, not for the account: a stolen cookie must not use up the requests of its owner.
      if (!allow(ticket.number)) return { state: "busy" };
      const sessions = ended();
      if (!sessions) return { state: "silent" };
      try {
        if (!await sessions.isEnded(ticket)) return { state: "in", ticket };
      } catch {
        return { state: "silent" };
      }
      remember(ticket);
      return { state: "out" };
    },
    /**
     * Signs out. Not counted: somebody with a copy of the cookie could otherwise use up the requests and keep its owner from
     * ending it. Repeating it costs nothing. "failed": the database could not store it, so copies of the cookie stay valid.
     */
    async end(ticket: SessionTicket): Promise<"ended" | "before" | "failed"> {
      if (known.has(ticket.number)) return "before";
      try {
        const sessions = ended();
        if (!sessions) return "failed";
        const now = await sessions.end(sessionKey(ticket.number));
        remember(ticket);
        return now ? "ended" : "before";
      } catch {
        return "failed";
      }
    },
  };
}
