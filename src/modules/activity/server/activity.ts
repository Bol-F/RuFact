import "server-only";

import { consumeMemoryLimit } from "../../../../lib/server/rate-limit.ts";
import { currentSession, signedTicket } from "#src/modules/account/server/current-session.ts";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import type { SessionTicket } from "#src/modules/account/domain/session-ticket.ts";
import type { SignInAgreement } from "#src/modules/account/server/sign-in-http.ts";
import { sessionSecret } from "#src/modules/account/server/session.ts";
import { hasAgreed } from "#src/modules/privacy/domain/agreement.ts";
import { privacyOperator } from "#src/modules/privacy/server/operator.ts";
import { afterResponse } from "#src/platform/after-response.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { createActivityService, type ActivityService, type ActivityStore } from "../application/activity-service.ts";
import { MAX_ACTIONS, type ActionKind, type Origin, type Person } from "../domain/activity.ts";
import { createMemoryActivityStore, createRedisActivityStore } from "../infrastructure/activity-store.ts";
import { originOf } from "./activity-http.ts";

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

/** Nothing is recorded about anybody while the privacy policy cannot say who keeps the records. */
export const recordsOffered = () => privacyOperator() !== null;

/** No more in a day than the list holds. Each one costs the free database several commands, also when nobody agreed. */
const storeAction = async (id: number, kind: ActionKind, from?: Origin) => {
  if (consumeMemoryLimit(`action:${id}`, Date.now(), MAX_ACTIONS, 86_400).allowed) await activityService()?.action(id, kind, from);
};

/** What somebody did, never the text. Nothing happens for people who did not agree. */
export function recordAction(id: number, kind: ActionKind) {
  if (recordsOffered()) afterResponse("Recording an action", () => storeAction(id, kind));
}

/** The same for a route that does not need to know who is signed in. */
export function recordOwnAction(request: Request, kind: ActionKind) {
  const cookies = request.headers.get("cookie");
  if (!recordsOffered() || !signedTicket(cookies)) return;
  afterResponse("Recording an action", async () => {
    const session = await currentSession(cookies);
    if (session.state === "in") await storeAction(session.ticket.id, kind);
  });
}

const whereFrom = (request: Request) => originOf(request, process.env.VERCEL === "1");

/**
 * Somebody signed in, in a browser that has agreed. The account agrees before the answer goes out, so that nothing the page does
 * next comes too early, but only when the box was `ticked` for this very sign-in: an older tick may be of somebody else at the
 * same computer, or from before the account took its agreement back. Without room for another account the site works, and nothing
 * is recorded.
 */
export async function agreeAtSignIn(request: Request, ticket: SessionTicket, person: Person, ticked: boolean): Promise<SignInAgreement> {
  const records = activityService();
  if (!records || !recordsOffered()) return "unrecorded";
  const agreed = await records.agree(person, !ticked);
  if (agreed === "none") return "ask";
  if (agreed === "full") return "unrecorded";
  const from = whereFrom(request);
  afterResponse("Recording a sign-in", () => records.signIn(ticket, person, from));
  return "recorded";
}

/** Somebody agreed in the bot. Without room for another account the bot works all the same, and nothing is recorded. */
export async function agreeInBot(person: Person) {
  if (recordsOffered()) await activityService()?.agree(person);
}

/** Somebody took the agreement back in the bot. The account ends as it does on the site. */
export async function endInBot(id: number) {
  await activityService()?.end(id);
}

/**
 * A sign-in that ended leaves the list of browsers, whether or not anything new may be recorded. The sign-out itself is recorded
 * only in a browser that agreed: whoever came only to see or delete their data was told that nothing new is stored.
 */
export function recordSignOut(request: Request, { id, number }: SessionTicket) {
  const from = whereFrom(request), agreed = recordsOffered() && hasAgreed(request.headers.get("cookie"));
  afterResponse("Recording a sign-out", async () => {
    const records = activityService();
    await records?.removeSignIns(id, [sessionKey(number)]);
    if (agreed) await storeAction(id, "sign-out", from);
  });
}
