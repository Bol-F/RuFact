import "server-only";

import { currentSession, signedTicket } from "#src/modules/account/server/current-session.ts";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { sessionSecret, type SessionTicket } from "#src/modules/account/server/session.ts";
import { privacyOperator } from "#src/modules/privacy/server/operator.ts";
import { afterResponse } from "#src/platform/after-response.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { createActivityService, type ActivityService, type ActivityStore } from "../application/activity-service.ts";
import type { ActionKind, Person } from "../domain/activity.ts";
import { readDevice } from "../domain/device.ts";
import { createMemoryActivityStore, createRedisActivityStore } from "../infrastructure/activity-store.ts";

// The development server may load this file more than once; the memory has to be the same each time.
const shared = globalThis as typeof globalThis & { rufactActivity?: ActivityStore };

/** Null when there is no database. Development and the browser tests then use memory; in production nothing is recorded. */
export function activityService(): ActivityService | null {
  const redis = sharedRedis();
  const secret = sessionSecret();
  const store = redis ? createRedisActivityStore(redis, keyNamespace())
    : process.env.NODE_ENV === "production" ? null : shared.rufactActivity ??= createMemoryActivityStore();
  return store && secret ? createActivityService({ store, secret, now: Date.now }) : null;
}

/** Nothing new is recorded about anybody while the privacy page cannot say who keeps the records. */
export const recordsOffered = () => privacyOperator() !== null;

/** What somebody did, never the text. Nothing happens for people who did not agree. */
export function recordAction(id: number, kind: ActionKind) {
  if (recordsOffered()) afterResponse("Recording an action", async () => activityService()?.action(id, kind));
}

/** The same for a route that does not need to know who is signed in. */
export function recordOwnAction(request: Request, kind: ActionKind) {
  const cookies = request.headers.get("cookie");
  if (!recordsOffered() || !signedTicket(cookies)) return;
  afterResponse("Recording an action", async () => {
    const session = await currentSession(cookies);
    if (session.state === "in") await activityService()?.action(session.ticket.id, kind);
  });
}

export function recordSignIn(request: Request, ticket: SessionTicket, person: Person) {
  const device = readDevice(request.headers.get("user-agent"));
  if (recordsOffered()) afterResponse("Recording a sign-in", async () => activityService()?.signIn(ticket, person, device));
}

/** A sign-in that ended leaves the list of browsers, whether or not anything new may be recorded. */
export function recordSignOut({ id, number }: SessionTicket) {
  afterResponse("Recording a sign-out", async () => {
    const records = activityService();
    await records?.removeSignIns(id, [sessionKey(number)]);
    if (recordsOffered()) await records?.action(id, "sign-out");
  });
}
