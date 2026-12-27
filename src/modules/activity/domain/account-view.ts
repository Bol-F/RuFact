import type { Account } from "./activity.ts";

/**
 * What a person learns about their own account. Visits, addresses, devices and actions are for the admin only, so they have no
 * place here: whatever stands in this answer can be read by everybody who is signed in to the account.
 */
export interface AccountView {
  signedIn: true;
  /** The Telegram ID. Each change names it, because somebody else may have signed in since the page was opened. */
  id: number;
  /** Records are being kept. While they are not, whatever is stored can still be deleted. */
  offered: boolean;
  /** Telegram has just confirmed the sign-in. Without that some buttons ask for it first. */
  confirmed: boolean;
  account: Pick<Account, "agreed" | "current"> | null;
  /** This browser agreed, but there is no room for another account. */
  full: boolean;
  /** When the last of an account that this person deleted before is gone. */
  erased: number | null;
}
