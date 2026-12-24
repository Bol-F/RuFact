import type { Account, Records, SignIn } from "#src/modules/activity/domain/activity.ts";
import type { Entitlement } from "#src/modules/billing/domain/plans.ts";

/** One row of the list: somebody who signed in and agreed to records. */
export interface ListedAccount extends Account {
  /** Names the account in addresses and in the log. It is a keyed hash, so it says nothing about the person. */
  key: string;
  plan: Entitlement | null;
}

/** Everything the panel shows about one account. The person sees the same records on the account page. */
export interface OpenedAccount extends ListedAccount, Pick<Records, "visits" | "actions"> {
  signIns: SignIn[];
  /** Whether the person keeps a history of texts and chats, never what is in it. Null when the site has no history. */
  historyOn: boolean | null;
  /** The admin's own account. Its sign-ins are ended on the account page, where one stays open. */
  own: boolean;
}

/** On which day (in Tashkent) an admin opened somebody's records. */
export interface AccountOpening { day: string; admin: number; account: string }

export const isAccountKey = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/u.test(value);

/** What the list looks for: part of a name, of a @username or of an ID. */
export function findAccounts<T extends Pick<Account, "person">>(accounts: T[], query: string): T[] {
  const wanted = query.trim().replace(/^@/u, "").toLocaleLowerCase();
  if (!wanted) return accounts;
  return accounts.filter(({ person: { id, name, username } }) => [name, username, String(id)].some(text => text?.toLocaleLowerCase().includes(wanted)));
}
