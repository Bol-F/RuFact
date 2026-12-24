import { AGREEMENT_CHANGED } from "#src/modules/privacy/domain/agreement.ts";
import { forgetVisits } from "#src/modules/activity/client/visits.ts";
import { forgetTabChat, setCloudHistoryFlag, setSignedInHint } from "./history-cloud.ts";

let signOuts = 0, readAgain: (() => void) | undefined;
const endSignIn = () => fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);

/**
 * The answer to a sign-in, or null when somebody has signed out on this page since it was sent. Its cookie arrives after
 * the sign-out then, so that sign-in is ended too, and the page must not act on it.
 */
export async function unlessSignedOut(signIn: Promise<Response>): Promise<Response | null> {
  const before = signOuts;
  const response = await signIn.catch((error: unknown) => { if (signOuts === before) throw error; return null; });
  if (signOuts === before) return response;
  // A sign-in that failed gave no cookie, so there is only that of whoever has signed in since.
  if (response?.ok) {
    await endSignIn();
    readAgain?.();
  }
  return null;
}

/**
 * Signs out in this browser and leaves nothing behind for the next person at the same tab. `loadAgain` is called when a
 * sign-in that was under way has been ended too: the page may have read the account with its cookie in between.
 */
export async function signOutHere(loadAgain?: () => void) {
  signOuts += 1;
  readAgain = loadAgain;
  setCloudHistoryFlag(false);
  setSignedInHint(false);
  forgetTabChat();
  forgetVisits();
  // At once, without waiting for a sign-in that is still under way: it may take long, or never be answered.
  await endSignIn();
  // The server has cleared the agreement of this browser too.
  window.dispatchEvent(new Event(AGREEMENT_CHANGED));
}
