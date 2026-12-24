import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { Device } from "./device.ts";
import type { Place } from "./place.ts";

/** Goes up when the privacy policy changes in substance. Everybody is then asked again before they can use the site. */
export const NOTICE_VERSION = 2;

const DAY = 24 * 60 * 60 * 1000;
export const ENTRY_DAYS = 30;
export const ACCOUNT_DAYS = 365;
export const ENTRY_MS = ENTRY_DAYS * DAY;
export const ACCOUNT_MS = ACCOUNT_DAYS * DAY;
/** Opening pages belongs to the same visit until nobody has opened one for this long. */
export const VISIT_GAP_MS = 30 * 60 * 1000;

/** The free database is shared with everything else, so all of this has to stay bounded. */
export const MAX_ACCOUNTS = 500;
export const MAX_VISITS = 100;
export const MAX_ACTIONS = 200;
export const MAX_SIGN_INS = 20;

export const ACTION_KINDS = ["sign-in", "sign-out", "check", "chat", "upload", "plan", "history-on", "history-off", "bot-check", "bot-chat"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

/** The site's own addresses. A visit never stores another one, because an address can carry anything. */
export const SITE_PAGES = ["/", "/account", "/api-docs", "/chat", "/model", "/plans", "/privacy", "/profile", "/support"] as const;
export type VisitedPage = (typeof SITE_PAGES)[number] | "other";
export const visitedPage = (value: unknown): VisitedPage => SITE_PAGES.find(page => page === value) ?? "other";

export interface Person {
  id: number;
  name?: string;
  username?: string;
}

export interface Visit {
  at: number;
  place: Place;
  device: Device;
  locale: AppLocale;
  page: VisitedPage;
}

/** Where something was done: known for signing in and out, which may happen in a browser that never visits again. */
export interface Origin {
  place?: Place;
  device?: Device;
}

export interface Action extends Origin {
  at: number;
  kind: ActionKind;
}

/** A browser that signed in or came back since the person agreed. */
export interface SignIn {
  /** Hash of the sign-in's number: enough to end it, useless for signing in. */
  session: string;
  /** When Telegram confirmed it. */
  started: number;
  /** Null until this browser records visits. */
  lastVisit: number | null;
  device: Device;
}

export interface Account {
  person: Person;
  /** When the person agreed to the current policy, or to an older one if `current` is false. */
  agreed: number;
  current: boolean;
  /** Checks and chats are saved in the account. On from the agreement until the person switches it off. */
  saving: boolean;
  /** The first agreement ever. Nothing from before it is known. */
  since: number;
  /** The last visit, or the last use of the bot. */
  lastSeen: number;
}

/** An account that its owner deleted. The rest of it ends 30 days later. */
export interface DeletedAccount {
  person: Person;
  at: number;
  since: number;
  lastSeen: number;
}

/** When everything about a deleted account is gone. */
export const erasedAt = ({ at }: Pick<DeletedAccount, "at">) => at + ENTRY_MS;

export interface Records {
  account: Account | null;
  /** Entries from before `account.since` belong to this one. */
  deleted: DeletedAccount | null;
  visits: Visit[];
  actions: Action[];
  signIns: SignIn[];
}
