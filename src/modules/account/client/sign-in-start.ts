/**
 * A one-time code made when sign-in starts in this browser. It travels to the bot and back in the button's address.
 * Only a returning address carrying the same code is used at once: nobody else can guess it, so a link somebody else
 * sends still asks which account to sign in to and cannot silently put a visitor into another account.
 */
const KEY = "rufact.signin-started";
export const SIGN_IN_WINDOW_MS = 10 * 60 * 1000;

/** Why somebody who is signed in goes to Telegram again: "confirm" is for a button on the account page, otherwise the panel. */
export type SignInPurpose = "confirm" | "";
/** `ticked`: the box under the privacy policy was ticked next to the button of this very sign-in. */
export interface SignInStart { purpose: SignInPurpose; ticked: boolean }

export function markSignInStarted(storage: Pick<Storage, "setItem">, code: string, now: number, { purpose, ticked }: SignInStart = { purpose: "", ticked: false }) {
  try { storage.setItem(KEY, `${now}|${code}|${purpose}|${ticked ? "ticked" : ""}`); } catch { /* Blocked storage: the confirm button is shown instead. */ }
}

/** What this browser started, once per start and for the matching code only. Null for everything else. */
export function takeSignInStarted(storage: Pick<Storage, "getItem" | "removeItem">, code: string | null, now: number): SignInStart | null {
  try {
    const [at, expected, purpose, ticked] = (storage.getItem(KEY) ?? "").split("|");
    if (!code || code !== expected) return null;
    storage.removeItem(KEY);
    if (now < Number(at) || now - Number(at) > SIGN_IN_WINDOW_MS) return null;
    return { purpose: purpose === "confirm" ? "confirm" : "", ticked: ticked === "ticked" };
  } catch { return null; }
}
