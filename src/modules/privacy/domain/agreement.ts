import { ACCOUNT_DAYS, NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";

/**
 * Set by the server in a browser where somebody ticked the box; its value is the version of the privacy policy. Without it
 * the site can be read, but it checks, answers and uploads nothing. The page reads it to know whether to show the box.
 */
export const AGREED_COOKIE = "rufact_agreed";

/** What the cookie and the bot store: an older version does not count, so whoever agreed to that one is asked again. */
export const AGREEMENT_VERSION = String(NOTICE_VERSION);
/** Not longer than an account's row in the database, so that neither says more than the account does. */
export const AGREEMENT_SECONDS = ACCOUNT_DAYS * 86_400;

/** The answer of every route that needs the tick: 428 Precondition Required. */
export const NOT_AGREED = { status: 428, body: { error: "agree" } } as const;

export const agreedCookieHeader = (on: boolean, secure: boolean) =>
  `${AGREED_COOKIE}=${on ? AGREEMENT_VERSION : ""}; Path=/; Max-Age=${on ? AGREEMENT_SECONDS : 0}; SameSite=Lax${secure ? "; Secure" : ""}`;

export const hasAgreed = (cookies: string | null) => Boolean(cookies?.split(";").some(part => part.trim() === `${AGREED_COOKIE}=${AGREEMENT_VERSION}`));

/** On <html> in a browser that has agreed, so that the box is hidden before React takes over. */
export const AGREED_ATTRIBUTE = "data-agreed";
/** Runs before the first paint, next to the saved settings. */
export const AGREEMENT_BOOT_SCRIPT = `try{if(document.cookie.split(";").some(function(c){return c.trim()===${JSON.stringify(`${AGREED_COOKIE}=${AGREEMENT_VERSION}`)}}))document.documentElement.setAttribute(${JSON.stringify(AGREED_ATTRIBUTE)},"")}catch(e){}`;

/** Sent in the browser when the cookie may have changed, and when somebody tries to use the site without it. */
export const AGREEMENT_CHANGED = "rufact.agreement", AGREEMENT_NEEDED = "rufact.agreement-needed";
