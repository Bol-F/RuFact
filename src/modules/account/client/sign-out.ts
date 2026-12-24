import { forgetVisits } from "#src/modules/activity/client/visits.ts";
import { forgetTabChat, setCloudHistoryFlag, setSignedInHint } from "./history-cloud.ts";

let signingIn: Promise<unknown> = Promise.resolve();

/** A sign-in that is under way. Its cookie could otherwise arrive after somebody has signed out. */
export function signInUnderWay<T>(request: Promise<T>): Promise<T> {
  signingIn = request.catch(() => undefined);
  return request;
}

/** Signs out in this browser and leaves nothing behind for the next person at the same tab. */
export async function signOutHere() {
  setCloudHistoryFlag(false);
  setSignedInHint(false);
  forgetTabChat();
  forgetVisits();
  await signingIn;
  await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
}
