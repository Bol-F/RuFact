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

/**
 * How many endings a server remembers. It must be more than anybody can collect, because a full list is emptied: whoever sends
 * one cookie more than that in turn would pay for each of them again and again. An account signs in 10 times a day and an
 * admin 40, and a cookie lives for 400 days.
 */
const REMEMBERED = 20_000;

/**
 * Asks whether a correctly signed sign-in still counts. An ending is final, so this server remembers it: a cookie that was
 * ended could otherwise cost a database command with every request for as long as its signature is valid. Requests of an
 * account that come at the same moment share one question, whichever sign-in they use, and so do those that sign out: a
 * burst would otherwise cost one for each of them on every server it reaches.
 *
 * `allow` is for a question without a turn. A turn has a daily limit of its own, and requests with cookies that turn out to
 * be ended must not close the account to its owner.
 */
export function createSessionCheck({ ended, allow }: { ended: () => EndedSessions | null; allow: (ticket: SessionTicket) => boolean }) {
  const known = new Set<string>();
  const asking = createSharedQuestions<SessionTicket, Set<string>>();
  const ending = createSharedQuestions<SessionTicket, { now: boolean }>();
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
      if (!turn && !allow(ticket)) return { state: "busy" };
      const sessions = ended();
      if (!sessions) return { state: "silent" };
      try {
        const open = await asking(String(ticket.id), ticket, tickets => sessions.openNumbers(ticket.id, tickets));
        if (open.has(ticket.number)) return !turn || await turn.count() ? { state: "in", ticket } : { state: "busy" };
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
     * However often that happens, the next one asks again: a copy must not be able to take the owner's sign-out away.
     */
    async end(ticket: SessionTicket): Promise<"ended" | "before" | "failed"> {
      if (known.has(ticket.number)) return "before";
      try {
        const sessions = ended();
        if (!sessions) return "failed";
        const answer = await ending(ticket.number, ticket, async () => ({ now: await sessions.end(sessionKey(ticket.number)) }));
        remember(ticket);
        const { now } = answer;
        // Of all who share the answer, only the first has ended it.
        answer.now = false;
        return now ? "ended" : "before";
      } catch {
        return "failed";
      }
    },
  };
}
