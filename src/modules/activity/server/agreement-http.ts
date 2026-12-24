import { NOT_SIGNED_IN_STATUS } from "#src/modules/account/application/session-check.ts";
import { agreedCookieHeader } from "#src/modules/privacy/domain/agreement.ts";
import { NO_STORE, ownJson, refuse } from "#src/platform/http/json-body.ts";
import { NOTICE_VERSION } from "../domain/activity.ts";
import { visitsCookieHeader } from "../domain/visits-cookie.ts";
import { visitOf, withCookies, type AccountDependencies } from "./activity-http.ts";

const MAX_BODY_BYTES = 1_000;

export interface AgreementDependencies extends Pick<AccountDependencies, "ticket" | "session" | "records" | "offered" | "person" | "onVercel" | "secure"> {
  /** The site saves checks and chats at all. */
  historyKept: () => boolean;
  /** The saved texts of the account and the agreement given in the bot. Safe to repeat. */
  forgetTexts: (id: number) => Promise<void>;
}

/**
 * The tick in front of everything, and taking it back. For somebody who is signed in, the account agrees first and the browser
 * gets its cookie only after that, so "signed in, with the cookie" always means that the account agreed too.
 */
export async function handleAgreement(request: Request, deps: AgreementDependencies): Promise<Response> {
  const body = await ownJson(request, MAX_BODY_BYTES);
  if (body instanceof Response) return body;
  const { agree } = body;
  if (typeof agree !== "boolean") return refuse("invalid", 400);
  // The page may be older than the policy. The tick counts only for the text that it links to.
  if (agree && body.version !== NOTICE_VERSION) return refuse("notice", 409);
  const done = (saving: boolean | null, recorded: boolean) =>
    withCookies(Response.json({ ok: true, saving }, { headers: NO_STORE }), [agreedCookieHeader(agree, deps.secure), visitsCookieHeader(recorded, deps.secure)]);

  const cookies = request.headers.get("cookie");
  const signed = deps.ticket(cookies);
  if (!signed) return done(null, false);
  // The account page names the account it shows. Somebody else may have signed in since then.
  if (body.id !== undefined && body.id !== signed.id) return refuse("account", 409);
  const session = await deps.session(cookies, agree ? "account-agree" : "account-protect");
  if (session.state === "out") return done(null, false);
  if (session.state !== "in") return refuse(session.state, NOT_SIGNED_IN_STATUS[session.state]);
  const { ticket } = session, records = deps.records();
  if (!records) return refuse("unavailable", 503);
  try {
    if (!agree) {
      await records.end(ticket.id);
      await deps.forgetTexts(ticket.id);
      return done(null, false);
    }
    // Nothing is recorded about anybody while the policy cannot say who keeps the records. The site itself still works.
    if (!deps.offered()) return done(null, false);
    const visit = visitOf(request, body, deps.onVercel);
    if (!visit) return refuse("invalid", 400);
    const person = await deps.person(ticket.id);
    // Telegram may take seconds to answer. Whoever deleted the account meanwhile must not get it back.
    const still = await deps.session(cookies);
    if (still.state !== "in") return still.state === "out" ? done(null, false) : refuse(still.state, NOT_SIGNED_IN_STATUS[still.state]);
    const agreed = await records.agree(person);
    if (agreed === "full") return done(null, false);
    await records.visit(ticket, visit);
    return done(deps.historyKept() ? agreed === "saving" : null, true);
  } catch {
    console.error("An agreement could not be stored.");
    return refuse("unavailable", 503);
  }
}
