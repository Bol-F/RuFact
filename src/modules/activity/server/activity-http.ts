import { clientAddress } from "../../../../lib/server/rate-limit.ts";
import { isAppLocale } from "../../../../lib/i18n.ts";
import { sessionKey, type EndedSessions } from "#src/modules/account/application/ended-sessions.ts";
import { NOT_SIGNED_IN_STATUS, type SignedIn } from "#src/modules/account/application/session-check.ts";
import type { AccountRequestKind } from "#src/modules/account/server/account-limits.ts";
import { isFreshSession, type SessionTicket } from "#src/modules/account/domain/session-ticket.ts";
import { clearedSessionCookieHeader } from "#src/modules/account/server/session.ts";
import { agreedCookieHeader, hasAgreed } from "#src/modules/privacy/domain/agreement.ts";
import { NO_STORE, ownJson, refuse } from "#src/platform/http/json-body.ts";
import { isFromOtherSite } from "#src/platform/http/strict-origin.ts";
import type { ActivityService } from "../application/activity-service.ts";
import { erasedAt, visitedPage, type Origin, type Person, type Visit } from "../domain/activity.ts";
import type { AccountView } from "../domain/account-view.ts";
import { readDevice } from "../domain/device.ts";
import { partOfAddress } from "../domain/place.ts";
import { visitsCookieHeader as mark } from "../domain/visits-cookie.ts";
import { readPlace } from "./read-place.ts";

/** These need a confirmation by Telegram from the last ten minutes. */
const NEEDS_CONFIRMATION: readonly unknown[] = ["end-session", "end-others", "delete"];

export interface ActivityDependencies {
  /** Who is signed in. The kind of request is counted, and "busy" also means that the account's day is used up. */
  session: (cookieHeader: string | null, kind?: AccountRequestKind) => Promise<SignedIn>;
  records: () => ActivityService | null;
  /** Records can be kept: the privacy policy names who keeps them. */
  offered: () => boolean;
  now: () => number;
  /** Vercel writes the headers about the place itself. */
  onVercel: boolean;
  /** Cookies only over HTTPS. */
  secure: boolean;
}

export interface AccountDependencies extends ActivityDependencies {
  /** What the cookie says by its signature alone. The sign-in may have been ended, so this is enough only to refuse. */
  ticket: (cookieHeader: string | null) => SessionTicket | null;
  sessions: () => EndedSessions | null;
  /** Name and @username as Telegram knows them now, or only the ID when Telegram does not answer. */
  person: (id: number) => Promise<Person>;
  /** Everything else that belongs to the account: history, picture, settings in the bot. Safe to repeat. */
  forgetTheRest: (id: number) => Promise<void>;
  /** The header that clears the panel's cookie, for an admin. */
  endAdminSession: (cookieHeader: string | null) => Promise<string | null>;
}

const MAX_BODY_BYTES = 1_000;

export function withCookies(response: Response, cookies: (string | null)[]) {
  for (const cookie of cookies) if (cookie) response.headers.append("Set-Cookie", cookie);
  return response;
}

const answer = (body: unknown, cookies: (string | null)[] = []) => withCookies(Response.json(body, { headers: NO_STORE }), cookies);

export const originOf = (request: Request, onVercel: boolean): Origin =>
  ({ place: readPlace(request.headers, clientAddress(request), onVercel), device: readDevice(request.headers.get("user-agent")) });

export function visitOf(request: Request, { page, locale, model }: Record<string, unknown>, onVercel: boolean): Omit<Visit, "at"> | null {
  if (!isAppLocale(locale)) return null;
  return {
    locale, page: visitedPage(page), device: readDevice(request.headers.get("user-agent"), model),
    place: readPlace(request.headers, clientAddress(request), onVercel),
  };
}

/**
 * A visit of somebody who agreed, in a browser where they agreed. When the account has no agreement any more, it was deleted or
 * taken back somewhere else, or this browser was signed out from there. It then forgets its own too, and the site asks again.
 */
export async function handleVisit(request: Request, deps: ActivityDependencies): Promise<Response> {
  const body = await ownJson(request, MAX_BODY_BYTES);
  if (body instanceof Response) return body;
  const stopped = (answer: Response) => withCookies(answer, [mark(false, deps.secure), agreedCookieHeader(false, deps.secure)]);
  const session = await deps.session(request.headers.get("cookie"), "visit");
  if (session.state === "out") return stopped(refuse("out", NOT_SIGNED_IN_STATUS.out));
  if (session.state !== "in") return refuse(session.state, NOT_SIGNED_IN_STATUS[session.state]);
  if (!deps.offered()) return withCookies(refuse("off", 409), [mark(false, deps.secure)]);
  // The mark is renewed by every sign-in and can outlive the browser's agreement. The site asks here again, so nothing is recorded.
  if (!hasAgreed(request.headers.get("cookie"))) return stopped(refuse("off", 409));
  const visit = visitOf(request, body, deps.onVercel);
  if (!visit) return refuse("invalid", 400);
  try {
    const result = await deps.records()?.visit(session.ticket, visit);
    if (result === "unknown") return stopped(refuse("off", 409));
    return result ? answer({ ok: true }) : refuse("unavailable", 503);
  } catch {
    console.error("A visit could not be stored.");
    return refuse("unavailable", 503);
  }
}

/** What an account shows its owner, and everything the owner can do with it. */
export async function handleAccount(request: Request, deps: AccountDependencies): Promise<Response> {
  const cookies = request.headers.get("cookie");
  if (request.method === "GET" && isFromOtherSite(request)) return refuse("rejected", 403);
  const body = request.method === "GET" ? null : await ownJson(request, MAX_BODY_BYTES);
  if (body instanceof Response) return body;
  // What the cookie alone can answer costs neither the database nor anything of the account's day.
  const signed = deps.ticket(cookies);
  if (!signed) return body ? refuse("out", NOT_SIGNED_IN_STATUS.out) : answer({ signedIn: false });
  // The page may show an account that was signed out in another tab. Its buttons must not act on whoever is signed in now.
  if (body && body.id !== signed.id) return refuse("account", 409);
  const confirmed = isFreshSession(signed, deps.now());
  if (body && NEEDS_CONFIRMATION.includes(body.action) && !confirmed) return refuse("confirm", 401);
  // What protects a person is counted apart from what a script on the page or a stolen cookie could use up.
  const session = await deps.session(cookies, body ? "account-protect" : "account-read");
  if (session.state === "out" && !body) return answer({ signedIn: false });
  if (session.state !== "in") return refuse(session.state, NOT_SIGNED_IN_STATUS[session.state]);
  const { ticket } = session;
  const records = deps.records(), sessions = deps.sessions();
  if (!records || !sessions) return refuse("unavailable", 503);

  const own = sessionKey(ticket.number);
  const shown = <T extends Origin>(entry: T): T => confirmed || !entry.place?.ip ? entry : { ...entry, place: { ...entry.place, ip: partOfAddress(entry.place.ip) } };
  async function view(service: ActivityService, ended: EndedSessions): Promise<AccountView> {
    const { account, deleted, visits, actions, signIns } = await service.records(ticket.id);
    return {
      signedIn: true, id: ticket.id, offered: deps.offered(), confirmed, account, erased: deleted && erasedAt(deleted),
      full: !account && deps.offered() && hasAgreed(cookies) && await service.isFull(),
      visits: visits.map(shown), actions: actions.map(shown),
      signIns: (await ended.stillOpen(ticket.id, signIns)).map(signIn => ({ ...signIn, own: signIn.session === own })),
    };
  }

  try {
    if (!body) {
      const shown = await view(records, sessions);
      // The agreement was taken back somewhere else, or in the bot. This browser forgets it too, and the page asks again.
      const over = shown.offered && !shown.account?.current && !shown.full && hasAgreed(cookies);
      return answer(shown, over ? [mark(false, deps.secure), agreedCookieHeader(false, deps.secure)] : []);
    }
    switch (body.action) {
      case "withdraw":
        // Only for somebody who agreed to an older policy, which promised that one button deletes the records at once.
        if ((await records.records(ticket.id)).account?.current) return refuse("invalid", 400);
        await records.end(ticket.id);
        return answer(await view(records, sessions), [mark(false, deps.secure)]);
      case "end-session": {
        const signIn = (await records.records(ticket.id)).signIns.find(({ session }) => session === body.session);
        // Only what belongs to this account can be ended here. This browser signs out with its own button.
        if (!signIn || signIn.session === own) return refuse("missing", 410);
        await sessions.end(signIn.session);
        await records.removeSignIns(ticket.id, [signIn.session]);
        return answer(await view(records, sessions));
      }
      case "end-others": {
        // Somebody signed this browser out in the meantime.
        if (!await sessions.endOthers(ticket)) return refuse("out", 401);
        const { signIns } = await records.records(ticket.id);
        await records.removeSignIns(ticket.id, signIns.flatMap(({ session }) => session === own ? [] : [session]));
        return answer(await view(records, sessions));
      }
      case "delete": {
        // The sign-ins end last: if anything before that fails, the person is still signed in and can press the button again.
        await records.end(ticket.id);
        await deps.forgetTheRest(ticket.id);
        const adminCookie = await deps.endAdminSession(cookies);
        await sessions.endAll(ticket.id);
        return answer({ signedIn: false }, [clearedSessionCookieHeader(deps.secure), mark(false, deps.secure), agreedCookieHeader(false, deps.secure), adminCookie]);
      }
      default: return refuse("invalid", 400);
    }
  } catch {
    console.error("An account request failed.");
    return refuse("unavailable", 503);
  }
}

export interface SignOutDependencies {
  ticket: AccountDependencies["ticket"];
  end: (ticket: SessionTicket) => Promise<"ended" | "before" | "failed">;
  endAdminSession: (cookieHeader: string | null) => Promise<string | null>;
  /** After a sign-in ended just now. An ended cookie must not write into the records again and again. */
  ended: (ticket: SessionTicket) => void;
  secure: boolean;
}

/**
 * Ends the sign-in on the server too, so that a copied cookie stops working. This browser is signed out in any case, and forgets
 * the agreement: the next person here has to agree for themselves before anything is recorded about them.
 */
export async function signOut(cookies: string | null, deps: SignOutDependencies): Promise<Response> {
  const adminCookie = await deps.endAdminSession(cookies);
  const ticket = deps.ticket(cookies);
  const result = ticket ? await deps.end(ticket) : "before";
  if (result === "failed") console.error("A sign-out could not be stored, so copies of that cookie stay valid.");
  if (ticket && result === "ended") deps.ended(ticket);
  return answer({ ok: true, ended: result !== "failed" }, [clearedSessionCookieHeader(deps.secure), mark(false, deps.secure), agreedCookieHeader(false, deps.secure), adminCookie]);
}
