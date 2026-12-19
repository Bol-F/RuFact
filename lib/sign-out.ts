import { forgetTabChat, setCloudHistoryFlag, setSignedInHint } from "./history-cloud.ts";

/** Signs out in this browser and leaves nothing behind for the next person at the same tab. */
export async function signOutHere() {
  setCloudHistoryFlag(false);
  setSignedInHint(false);
  forgetTabChat();
  await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
}
