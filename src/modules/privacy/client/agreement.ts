import { setCloudHistoryFlag } from "#src/modules/account/client/history-cloud.ts";
import { reloadForOtherAccount } from "#src/modules/account/client/other-account.ts";
import { signOutHere } from "#src/modules/account/client/sign-out.ts";
import { visitDetails } from "#src/modules/activity/client/visits.ts";
import { NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";
import { AGREED_ATTRIBUTE, AGREEMENT_CHANGED, AGREEMENT_NEEDED, hasAgreed } from "../domain/agreement.ts";

export type AgreementProblem = "cookies" | "notice" | "busy" | "other";

/** A route refused although the cookie is here: the policy has changed since this page was opened. */
let refused = false;
let running: Promise<AgreementProblem | null> | null = null;

export const agreedHere = () => !refused && hasAgreed(document.cookie);

const mark = () => document.documentElement.toggleAttribute(AGREED_ATTRIBUTE, agreedHere());

/** Also when this tab comes back to the front, because the box may have been ticked in another one. */
export function subscribeAgreement(onChange: () => void): () => void {
  const read = () => { mark(); onChange(); };
  // The style rule hides the box by this mark. The agreement may have gone while nothing on the page was listening.
  mark();
  window.addEventListener(AGREEMENT_CHANGED, read);
  window.addEventListener("focus", read);
  return () => {
    window.removeEventListener(AGREEMENT_CHANGED, read);
    window.removeEventListener("focus", read);
  };
}

const changed = () => window.dispatchEvent(new Event(AGREEMENT_CHANGED));

async function send(agree: boolean, account?: number) {
  return fetch("/api/agreement", {
    method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agree, id: account, version: NOTICE_VERSION, ...await visitDetails(window.location.pathname) }),
  });
}

async function sendTick(account?: number): Promise<AgreementProblem | null> {
  try {
    const response = await send(true, account);
    if (response.status === 409) {
      const { error } = await response.json() as { error: string };
      if (error !== "account") return "notice";
      // Somebody else has signed in since this page was opened, and they have to see what they agree to.
      reloadForOtherAccount();
      return "other";
    }
    if (!response.ok) return response.status === 429 ? "busy" : "other";
    const { saving } = await response.json() as { saving: boolean | null };
    setCloudHistoryFlag(saving === true);
    refused = false;
    changed();
    return agreedHere() ? null : "cookies";
  } catch { return "other"; }
}

/** Somebody ticked the box, on a page that shows this `account` or none. Null when it worked. */
export function agree(account?: number): Promise<AgreementProblem | null> {
  return running ??= sendTick(account).finally(() => { running = null; });
}

/** Every box on the page says that it is needed, and the first one gets the focus. Also after a route answered 428. */
export function askForAgreement() {
  refused = hasAgreed(document.cookie);
  changed();
  window.dispatchEvent(new Event(AGREEMENT_NEEDED));
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".agreement input")?.focus());
}

/** Before anything that needs the tick. Waits for a tick that is under way; false means that the page now asks for one. */
export async function agreementReady(): Promise<boolean> {
  if (running) await running;
  if (agreedHere()) return true;
  askForAgreement();
  return false;
}

/** The person takes the agreement back. A signed-in account ends with it, so this browser signs out too. */
export async function takeAgreementBack(): Promise<boolean> {
  const response = await send(false).catch(() => null);
  if (!response?.ok) return false;
  await signOutHere();
  return true;
}

/** Thrown where a route answered 428. The page asks for the tick instead of showing an error. */
export class NotAgreedError extends Error {}
