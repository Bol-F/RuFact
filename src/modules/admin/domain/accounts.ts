import type { CloudChat, CloudCheck } from "#src/modules/account/domain/history-payload.ts";
import type { Account, DeletedAccount, Origin, Person, Records, SignIn } from "#src/modules/activity/domain/activity.ts";
import type { Entitlement } from "#src/modules/billing/domain/plans.ts";

interface ShownAccount {
  /** Names the account in addresses and in the log. It is a keyed hash, so it says nothing about the person. */
  key: string;
  person: Person;
  /** Null when the person deleted it and has not come back. */
  account: Account | null;
  /** An account deleted less than 30 days ago. Its records can still be seen. */
  deleted: DeletedAccount | null;
  plan: Entitlement | null;
}

/** One row of the list: somebody who signed in and agreed to the privacy policy. */
export interface ListedAccount extends ShownAccount {
  /** Where the person was last. */
  last: Origin | null;
}

/** What is saved of the person's checks and chats. `closed` counts older texts, saved when people were told that nobody reads them. */
export interface SavedTexts { checks: CloudCheck[]; chats: CloudChat[]; closed: number }

/** Everything the panel shows about one account. The person sees the same records on the account page. */
export interface OpenedAccount extends ShownAccount, Pick<Records, "visits" | "actions"> {
  signIns: SignIn[];
  /** Null when the site saves no texts. */
  texts: SavedTexts | null;
  /** The admin's own account. Its sign-ins are ended on the account page, where one stays open. */
  own: boolean;
}

/** On which day (in Tashkent) an admin opened somebody's records. */
export interface AccountOpening { day: string; admin: number; account: string }

export const isAccountKey = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/u.test(value);

/** What the list looks for: part of a name, of a @username or of an ID. */
export function findAccounts<T extends { person: Person }>(accounts: T[], query: string): T[] {
  const wanted = query.trim().replace(/^@/u, "").toLocaleLowerCase();
  if (!wanted) return accounts;
  return accounts.filter(({ person: { id, name, username } }) => [name, username, String(id)].some(text => text?.toLocaleLowerCase().includes(wanted)));
}
