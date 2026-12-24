import { createHmac } from "node:crypto";
import { createDailyLimit } from "#src/platform/daily-limit.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import type { AccountTurn } from "../application/session-check.ts";
import { isFreshSession, type SessionTicket } from "../domain/session-ticket.ts";
import { sessionSecret } from "./session.ts";

/**
 * How often one account may ask in a UTC day, and how much of that a single sign-in may use. All of it is far above what a
 * person does: the highest plan has 150 checks a day and each one is saved once; deleting all 25 kept items one by one
 * also loads the list 25 times; a visit begins at most twice an hour.
 *
 * Each kind is counted apart. The site saves and records by itself, and that must never keep a person from deleting. The
 * second number keeps one sign-in from using up the day of the others on the same server. For "sign-in" it says how often
 * the same data from Telegram may be sent again.
 */
export const REQUESTS_PER_DAY = {
  "plan": [100, 80],
  "invoice": [20, 15],
  "history-read": [100, 80],
  "history-save": [300, 300],
  "history-delete": [100, 80],
  "account-read": [60, 40],
  "account-agree": [10, 8],
  "account-protect": [30, 20],
  "visit": [50, 50],
  "sign-in": [20, 5],
} as const satisfies Record<string, readonly [account: number, signIn: number]>;
export type AccountRequestKind = keyof typeof REQUESTS_PER_DAY;

/**
 * What the owner needs to throw out a stolen cookie. While Telegram's confirmation is fresh, these are counted by
 * themselves: a cookie that was copied earlier is never fresh, so it can use up nothing of this, on however many servers.
 */
export const CONFIRMED_REQUESTS_PER_DAY = { "history-read": 40, "account-read": 40, "account-protect": 20 } as const satisfies Partial<Record<AccountRequestKind, number>>;

// Outside every request: this is the server's memory.
const limits = new Map<string, Record<"account" | "signIn", ReturnType<typeof createDailyLimit>>>([
  ...Object.entries(REQUESTS_PER_DAY).map(([kind, [account, signIn]]) => [kind, { account: createDailyLimit(account), signIn: createDailyLimit(signIn) }] as const),
  ...Object.entries(CONFIRMED_REQUESTS_PER_DAY).map(([kind, limit]) => [`${kind}-confirmed`, { account: createDailyLimit(limit), signIn: createDailyLimit(limit) }] as const),
]);

/** Null when the day is used up, which costs no command. Without a database there is nothing to protect. */
export function takeTurn(kind: AccountRequestKind, ticket: SessionTicket): AccountTurn | null {
  const redis = sharedRedis(), secret = sessionSecret();
  if (!redis || !secret) return { count: async () => true, giveBack() {} };
  const counted = kind in CONFIRMED_REQUESTS_PER_DAY && isFreshSession(ticket, Date.now()) ? `${kind}-confirmed` : kind;
  const limit = limits.get(counted)!;
  // Only this server counts the sign-in, which costs no command.
  const signIn = limit.signIn(ticket.number);
  if (!signIn) return null;
  const name = createHmac("sha256", secret).update(`requests:${ticket.id}`, "utf8").digest("base64url");
  const account = limit.account(`${keyNamespace()}:requests:${counted}:${name}`);
  if (!account) { signIn.giveBack(); return null; }
  return { count: () => account.count(redis), giveBack() { signIn.giveBack(); account.giveBack(); } };
}
