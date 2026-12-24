import type { Account, Action, SignIn, Visit } from "./activity.ts";

/** What a person sees about their own account. */
export interface AccountView {
  signedIn: true;
  /** Records can be switched on. While they cannot, whatever is stored can still be seen and deleted. */
  offered: boolean;
  /** This browser records visits. Every browser asks for itself. */
  here: boolean;
  /** Telegram has just confirmed the sign-in. Without that the addresses are shortened and some buttons ask for it first. */
  confirmed: boolean;
  account: Account | null;
  visits: Visit[];
  actions: Action[];
  signIns: (SignIn & { own: boolean })[];
}
