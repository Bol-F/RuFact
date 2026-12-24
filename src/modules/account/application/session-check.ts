import { createSharedQuestions } from "#src/shared/shared-questions.ts";
import type { SessionTicket } from "../domain/session-ticket.ts";
import { sessionKey, type EndedSessions } from "./ended-sessions.ts";

/**
 * "in" is the only answer that lets anybody do something. "busy": too many requests with this sign-in. "silent": the
 * database did not say whether the sign-in was ended, so it counts as unknown.
 */
export type SignedIn = { state: "in"; ticket: SessionTicket } | { state: "out" | "busy" | "silent" };

/** One request of an account out of those it has for today, see account-limits.ts. */
export interface AccountTurn { count(): Promise<boolean>; giveBack(): void }

/** What a route answers when nobody is known to be signed in. */
export const NOT_SIGNED_IN_STATUS = { out: 401, busy: 429, silent: 503 } as const;

const REMEMBERED = 1_000;

/**
 * Asks whether a correctly signed sign-in still counts. An ending is final, so this server remembers it: a cookie that was
 * ended could otherwise cost a database command with every request for as long as its signature is valid. Requests that
 * come at the same moment share one question, or a burst would cost one for each of them on every server it reaches.
 */
export function createSessionCheck({ ended, allow }: { ended: () => EndedSessions | null; allow: (ticket: SessionTicket) => boolean }) {
  const known = new Set<string>();
  const together = createSharedQuestions<boolean>();
  function remember({ number }: SessionTicket) {
    if (known.size >= REMEMBERED) known.clear();
    known.add(number);
  }
  return {
    /** `take` is for an address that reads the database for the account: null when the account's day is used up. */
    async check(ticket: SessionTicket | null, take?: (ticket: SessionTicket) => AccountTurn | null): Promise<SignedIn> {
      if (!ticket || known.has(ticket.number)) return { state: "out" };
      // Before any question to the database, so that a flood costs nothing.
      const turn = take?.(ticket);
      if (turn === null) return { state: "busy" };
      if (!allow(ticket)) { turn?.giveBack(); return { state: "busy" }; }
      const sessions = ended();
      if (!sessions) return { state: "silent" };
      try {
        if (!await together(ticket.number, () => sessions.isEnded(ticket))) return !turn || await turn.count() ? { state: "in", ticket } : { state: "busy" };
      } catch {
        return { state: "silent" };
      }
      remember(ticket);
      turn?.giveBack();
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
