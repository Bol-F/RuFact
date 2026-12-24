import "server-only";

import { consumeMemoryLimit } from "../../../../lib/server/rate-limit.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { createEndedSessions, type EndedSessions, type EndedSessionStore } from "../application/ended-sessions.ts";
import { createMemoryEndedSessionStore, createRedisEndedSessionStore } from "../infrastructure/ended-session-store.ts";
import { createSessionCheck, type SignedIn } from "../application/session-check.ts";
import { readCookie, readTicket, SESSION_COOKIE, sessionSecret } from "./session.ts";

// The development server may load this file more than once; the memory has to be the same each time.
const shared = globalThis as typeof globalThis & { rufactEndedSessions?: EndedSessionStore };

/** Null when there is no database. Development and the browser tests then use memory; in production nobody can be recognised. */
export function endedSessions(): EndedSessions | null {
  const redis = sharedRedis();
  const secret = sessionSecret();
  const store = redis ? createRedisEndedSessionStore(redis, keyNamespace())
    : process.env.NODE_ENV === "production" ? null : shared.rufactEndedSessions ??= createMemoryEndedSessionStore();
  return store && secret ? createEndedSessions({ store, secret, now: Date.now }) : null;
}

const sessionCheck = createSessionCheck({
  ended: endedSessions,
  // Per minute against a loop, per day because the free database counts by the month.
  allow: key => consumeMemoryLimit(`session:${key}`, Date.now(), 60, 60).allowed && consumeMemoryLimit(`session-day:${key}`, Date.now(), 1_000, 86_400).allowed,
});

/** Asks whether a sign-in with a valid signature was ended meanwhile. */
export const checkSession = sessionCheck.check;
/** Ends one sign-in, with every copy of its cookie. */
export const endSession = sessionCheck.end;

/** The sign-in of a request by its signature alone. It may have been ended, so this is never enough to show or change anything. */
export const signedTicket = (cookieHeader: string | null) => readTicket(readCookie(cookieHeader, SESSION_COOKIE), Date.now(), sessionSecret());

/** Who is signed in. Every route that shows or changes something of an account asks this. */
export const currentSession = (cookieHeader: string | null): Promise<SignedIn> => checkSession(signedTicket(cookieHeader));
