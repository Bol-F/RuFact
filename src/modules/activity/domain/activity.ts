import type { AppLocale } from "../../../../lib/i18n.ts";
import type { Device } from "./device.ts";
import type { Place } from "./place.ts";

/** Goes up when the notice changes in substance. Recording then stops until the person agrees to the new text. */
export const NOTICE_VERSION = 1;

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

export interface Action {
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
  /** When the person agreed to the current notice, or to an older one if `current` is false. */
  agreed: number;
  current: boolean;
  /** The first agreement ever. Nothing from before it is known. */
  since: number;
  lastVisit: number;
}

export interface Records {
  account: Account | null;
  visits: Visit[];
  actions: Action[];
  signIns: SignIn[];
}
