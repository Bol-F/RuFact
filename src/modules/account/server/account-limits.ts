import { createHmac } from "node:crypto";
import { createDailyLimit } from "#src/platform/daily-limit.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import type { AccountTurn } from "../application/session-check.ts";
import { isFreshSession, type SessionTicket } from "../domain/session-ticket.ts";
import { sessionSecret } from "./session.ts";

/**
 * How often one account may ask in a UTC day, and how much of that a single sign-in may use. All of it is far above what a
 * person does: the highest plan has 150 checks a day; the site saves each check and each answered question once; 25 items
 * can be deleted one by one; a visit begins at most twice an hour.
 *
 * Each kind is counted apart. The site saves and records by itself, and that must never keep a person from deleting. The
 * second number keeps one sign-in from using up the day of the others on the same server. For "sign-in" it says how often
 * the same data from Telegram may be sent again.
 *
 * "analyze" is a check or a question to the chat, "extract" an upload. An address without a sign-in has the same numbers in
 * src/platform/rate-limit.ts.
 */
export const REQUESTS_PER_DAY = {
  "analyze": [200, 200],
  "extract": [150, 150],
  "plan": [100, 80],
  "invoice": [20, 15],
  "history-read": [100, 80],
  "history-save": [220, 220],
  "history-delete": [100, 80],
  "account-read": [60, 40],
  "account-agree": [10, 8],
  "account-protect": [30, 20],
  "visit": [50, 50],
  "sign-in": [10, 5],
  // The panel asks its admins again every 12 hours, and whenever they go to another browser.
  "admin-sign-in": [40, 5],
} as const satisfies Record<string, readonly [account: number, signIn: number]>;
export type AccountRequestKind = keyof typeof REQUESTS_PER_DAY;

/**
 * What the owner needs to throw out a stolen cookie, for each sign-in of the first ten minutes after Telegram's confirmation.
 * These are counted for the sign-in, not for the account: no other sign-in can use them up, on however many servers and
 * however fresh it is itself. What goes beyond them counts as an ordinary request. An account signs in at most 10 times a day, an admin 40.
 */
export const CONFIRMED_REQUESTS_PER_SIGN_IN = { "history-read": 6, "account-read": 8, "account-protect": 5 } as const satisfies Partial<Record<AccountRequestKind, number>>;

// Outside every request: this is the server's memory.
const limits = new Map(Object.entries(REQUESTS_PER_DAY).map(([kind, [account, signIn]]) => [kind, { account: createDailyLimit(account), signIn: createDailyLimit(signIn) }] as const));
const confirmedLimits = new Map(Object.entries(CONFIRMED_REQUESTS_PER_SIGN_IN).map(([kind, limit]) => [kind, createDailyLimit(limit)] as const));

/** Null when the day is used up, which costs no command. Without a database there is nothing to protect. */
export function takeTurn(kind: AccountRequestKind, ticket: SessionTicket): AccountTurn | null {
  const redis = sharedRedis(), secret = sessionSecret();
  if (!redis || !secret) return { count: async () => true, giveBack() {} };
  const keyOf = (counted: string, whom: string) =>
    `${keyNamespace()}:requests:${counted}:${createHmac("sha256", secret).update(`requests:${whom}`, "utf8").digest("base64url")}`;

  const ordinary = (): AccountTurn | null => {
    const limit = limits.get(kind)!;
    // Only this server counts the sign-in, which costs no command.
    const signIn = limit.signIn(ticket.number);
    if (!signIn) return null;
    const account = limit.account(keyOf(kind, String(ticket.id)));
    if (!account) { signIn.giveBack(); return null; }
    return { count: () => account.count(redis), giveBack() { signIn.giveBack(); account.giveBack(); } };
  };

  const own = isFreshSession(ticket, Date.now()) ? confirmedLimits.get(kind)?.(keyOf(`${kind}-confirmed`, `${ticket.id}:${ticket.number}`)) : null;
  if (!own) return ordinary();
  return { count: async () => await own.count(redis) || await ordinary()?.count() === true, giveBack: own.giveBack };
}
