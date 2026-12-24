import { ACCOUNT_DAYS, NOTICE_VERSION } from "./activity.ts";

/**
 * Set by the server in a browser where somebody is signed in to an account that agreed; its value is the version of the policy.
 * Signing out takes it away, while the agreement of the browser itself stays. A cookie rather than the browser's storage, because
 * Safari empties the storage after a week without a visit.
 */
export const VISITS_COOKIE = "rufact_visits";

/** Readable by the page on purpose: it only says that this browser may tell the server about a visit. */
export const visitsCookieHeader = (on: boolean, secure: boolean) =>
  `${VISITS_COOKIE}=${on ? NOTICE_VERSION : ""}; Path=/; Max-Age=${on ? ACCOUNT_DAYS * 86_400 : 0}; SameSite=Lax${secure ? "; Secure" : ""}`;
