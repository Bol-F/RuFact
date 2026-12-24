import { forgetVisits } from "#src/modules/activity/client/visits.ts";
import { forgetTabChat, setCloudHistoryFlag, setSignedInHint } from "./history-cloud.ts";

/** Signs out in this browser and leaves nothing behind for the next person at the same tab. */
export async function signOutHere() {
  setCloudHistoryFlag(false);
  setSignedInHint(false);
  forgetTabChat();
  forgetVisits();
  await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
}
