import type { Account, Action, SignIn, Visit } from "./activity.ts";

/** What a person sees about their own account. */
export interface AccountView {
  signedIn: true;
  /** The Telegram ID. Each change names it, because somebody else may have signed in since the page was opened. */
  id: number;
  /** Records are being kept. While they are not, whatever is stored can still be seen and deleted. */
  offered: boolean;
  /** Telegram has just confirmed the sign-in. Without that the addresses are shortened and some buttons ask for it first. */
  confirmed: boolean;
  account: Account | null;
  /** This browser agreed, but there is no room for another account. */
  full: boolean;
  /** When the last of an account that this person deleted before is gone. Entries from before `account.since` belong to it. */
  erased: number | null;
  visits: Visit[];
  actions: Action[];
  signIns: (SignIn & { own: boolean })[];
}
