/**
 * A one-time code made when sign-in starts in this browser. It travels to the bot and back in the button's address.
 * Only a returning address carrying the same code is used at once: nobody else can guess it, so a link somebody else
 * sends still asks which account to sign in to and cannot silently put a visitor into another account.
 */
const KEY = "rufact.signin-started";
export const SIGN_IN_WINDOW_MS = 10 * 60 * 1000;

export function markSignInStarted(storage: Pick<Storage, "setItem">, code: string, now: number) {
  try { storage.setItem(KEY, `${now}|${code}`); } catch { /* Blocked storage: the confirm button is shown instead. */ }
}

/** True once per start, for the matching code only. */
export function takeSignInStarted(storage: Pick<Storage, "getItem" | "removeItem">, code: string | null, now: number): boolean {
  try {
    const [at, expected] = (storage.getItem(KEY) ?? "").split("|");
    if (!code || code !== expected) return false;
    storage.removeItem(KEY);
    return now >= Number(at) && now - Number(at) <= SIGN_IN_WINDOW_MS;
  } catch { return false; }
}
