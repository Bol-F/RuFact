import { isTelegramUserId } from "#src/shared/telegram-identity.ts";
import { isAccountKey } from "./accounts.ts";

/** What the panel writes down about the admin's own actions. An account appears only as its opaque key, never with a name. */
export const ADMIN_ACTIONS = ["sign-in", "holiday-add", "holiday-change", "holiday-on", "holiday-off", "holiday-remove", "session-end", "sessions-end", "account-erase"] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];
export const ADMIN_LOG_SECONDS = 365 * 24 * 60 * 60;
export const ADMIN_LOG_MAX = 1_000;
/** Opened records have a list of their own, so that they never push the entries above out of the log. */
export const OPENINGS_MAX = 5_000;
/** How many of the latest entries the panel shows. */
export const ADMIN_LOG_SHOWN = 20;

export interface AdminLogEntry {
  at: number;
  admin: number;
  action: AdminAction;
  /** Name of the holiday at that moment, in the site's languages. */
  names?: { uz: string; ru: string; en: string };
  /** Key of the account whose sign-ins were ended, or whose last records were erased. */
  account?: string;
}

/** A stored entry, or null when it is not one. Values from the database are never trusted to have the right shape. */
export function parseAdminLogEntry(value: unknown): AdminLogEntry | null {
  if (!value || typeof value !== "object") return null;
  const { at, admin, action, names, account } = value as Record<string, unknown>;
  if (!Number.isSafeInteger(at) || !isTelegramUserId(admin) || !ADMIN_ACTIONS.includes(action as AdminAction)) return null;
  const entry: AdminLogEntry = { at: at as number, admin, action: action as AdminAction };
  if (names && typeof names === "object") {
    const { uz, ru, en } = names as Record<string, unknown>;
    if (typeof uz === "string" && typeof ru === "string" && typeof en === "string") entry.names = { uz, ru, en };
  }
  if (isAccountKey(account)) entry.account = account;
  return entry;
}
