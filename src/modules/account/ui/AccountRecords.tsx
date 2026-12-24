"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { localeTags } from "#src/shared/i18n/i18n.ts";
import { reloadForOtherAccount } from "../client/other-account.ts";
import { TelegramLogin, type TelegramReturn } from "./TelegramLogin.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { accountRequest, type AccountAnswer, type AccountRequest } from "#src/modules/activity/client/account-api.ts";
import { forgetVisits, visitDue } from "#src/modules/activity/client/visits.ts";
import { activityCopy } from "#src/modules/activity/copy/activity-copy.ts";
import type { AccountView } from "#src/modules/activity/domain/account-view.ts";
import { ActionList, deviceName, VisitList } from "#src/modules/activity/ui/RecordList.tsx";
import { AGREEMENT_CHANGED } from "#src/modules/privacy/domain/agreement.ts";
import { AgreementTick } from "#src/modules/privacy/ui/AgreementTick.tsx";
import "#src/modules/activity/ui/records.css";

type Message = { text: string; failed?: boolean };
/** "kept": the records stay for 30 days, as the current policy says. */
export type Deletion = "kept" | "erased";
const focusOnArrival = (button: HTMLButtonElement | null) => button?.focus();

/**
 * What the site knows about this account's visits and browsers, the box for an account that has not agreed yet, and the two
 * buttons that need a fresh confirmation: signing out elsewhere and deleting the account.
 */
export function AccountRecords({ account: owner, botUsername, returned, onReturnUsed, onAgreed, onSignedOut }: {
  /** The account this page shows. Somebody else may sign in here while it is open, and nothing of theirs may appear on it. */
  account: number;
  botUsername: string | null;
  /** The person has just come back from Telegram, already signed in here. */
  returned: TelegramReturn;
  onReturnUsed: () => void;
  /** The account agreed just now, so its texts are saved from now on. */
  onAgreed: () => void;
  onSignedOut: (deleted: Deletion | null) => void;
}) {
  const { locale } = useLanguage();
  const copy = activityCopy[locale];
  const [view, setView] = useState<AccountView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [safetyMessage, setSafetyMessage] = useState<Message | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** Raised to read the account again. */
  const [reads, setReads] = useState(0);
  const title = useRef<HTMLHeadingElement>(null), safety = useRef<HTMLHeadingElement>(null);

  const arrived = useEffectEvent((answer: AccountAnswer) => {
    if (view ? gone(answer) : isOther(answer)) return;
    if ("view" in answer) {
      setView(answer.view);
      // The server has just cleared an agreement that this account does not have any more, so the box has to appear.
      if (!answer.view.account?.current) window.dispatchEvent(new Event(AGREEMENT_CHANGED));
    }
    setFailed("error" in answer ? answer.error : null);
  });
  useEffect(() => {
    let current = true;
    void accountRequest().then(answer => { if (current) arrived(answer); });
    return () => { current = false; };
  }, [reads]);

  const confirming = returned?.data.id === String(owner) ? returned : null;
  // Telegram may be open in another account than this page. Only for a way back that began here: the data is not checked yet.
  const stranger = returned?.purpose === "confirm" && !confirming ? returned.data : null;
  const strangerShown = Boolean(stranger && (view || failed === "busy"));
  useEffect(() => { if (strangerShown) safety.current?.focus(); }, [strangerShown]);

  // Browsers without Uzbek month names print "M12"; a numeric date is readable everywhere.
  const language = locale === "uz" ? "en-GB" : localeTags[locale];
  const style = locale === "uz" ? "short" as const : "medium" as const;
  const moment = new Intl.DateTimeFormat(language, { dateStyle: style, timeStyle: "short" });
  const day = new Intl.DateTimeFormat(language, { dateStyle: style });

  const errorText = (error: string) => (copy.errors as Partial<Record<string, string>>)[error] ?? copy.errors.other;

  /** True when somebody else is signed in here by now. The page then loads again and shows theirs. */
  function isOther(answer: AccountAnswer) {
    const other = "view" in answer ? answer.view.id !== owner : "error" in answer && answer.error === "account";
    if (other) reloadForOtherAccount();
    return other;
  }

  /** True when the page is no longer for whoever is signed in here, or nobody is. */
  function gone(answer: AccountAnswer, deleted = false) {
    if ("signedOut" in answer) { leave(deleted); return true; }
    return isOther(answer);
  }

  /** Telegram may have confirmed in another tab meanwhile. The server is asked first, and only then the person. */
  async function onceConfirmed(then: () => void) {
    if (busy || !view) return;
    if (!view.confirmed) {
      setBusy(true);
      const answer = await accountRequest();
      setBusy(false);
      if (gone(answer)) return;
      if (!("view" in answer) || !answer.view.confirmed) { askToConfirm(); return; }
      setView(answer.view);
      setFailed(null);
      setAsking(false);
    }
    then();
  }

  /** Nothing of the account stays on the screen. */
  function leave(deleted: boolean) {
    setView(null);
    setFailed(null);
    onSignedOut(!deleted ? null : view?.account?.current || view?.erased ? "kept" : "erased");
  }

  /** Says what happened next to the button that was pressed, which may be gone by then. */
  async function change(request: AccountRequest, done: string, where: "records" | "safety") {
    if (busy || !view) return;
    setBusy(true);
    const answer = await accountRequest({ ...request, id: owner });
    setBusy(false);
    // Stopping works at once, even when the server cannot be reached. The mark of somebody else who has signed in since stays.
    if (request.action === "withdraw" && !("error" in answer && answer.error === "account")) forgetVisits();
    const say = where === "records" ? setMessage : setSafetyMessage;
    if (gone(answer, request.action === "delete")) return;
    if ("view" in answer) {
      setView(answer.view);
      setFailed(null);
      say({ text: done });
    } else if ("error" in answer && answer.error === "confirm") {
      // The ten minutes ran out on the open page, whatever the next answer says. Loaded again, it also shows shortened addresses.
      setMessage(null);
      setSafetyMessage(null);
      setDeleting(false);
      setView(now => now && { ...now, confirmed: false });
      setReads(count => count + 1);
      askToConfirm();
      return;
    } else if ("error" in answer) {
      say({ text: errorText(answer.error), failed: true });
      // Somebody with a copy of the cookie may have used up the day. After a confirmation there are requests that no copy can take.
      if (answer.error === "busy") setAsking(true);
    }
    (where === "records" ? title : safety).current?.focus();
  }

  function askToConfirm() {
    setAsking(true);
    safety.current?.focus();
  }

  function agreedNow() {
    setMessage(null);
    setReads(count => count + 1);
    onAgreed();
    title.current?.focus();
  }

  const confirmation = botUsername ? (
    <div className="record-confirm">
      <h3>{copy.confirmTitle}</h3>
      <p>{copy.confirmText}</p>
      <TelegramLogin botUsername={botUsername} purpose="confirm" returned={confirming} onUsed={onReturnUsed}
        onSignedIn={() => { visitDue(); setAsking(false); setSafetyMessage({ text: copy.confirmed }); setReads(count => count + 1); safety.current?.focus(); }}
        onError={() => setSafetyMessage({ text: copy.errors.other, failed: true })} />
    </div>
  ) : null;
  const strangerNote = stranger ? <p role="alert" className="record-message" data-failed>{copy.otherAccount(stranger.first_name || stranger.id, owner)}</p> : null;

  if (!view) {
    if (!failed) return null;
    if (failed !== "busy") return <p role="alert" className="account-error">{errorText(failed)}</p>;
    // The day is used up, perhaps by somebody with a copy of the cookie. Whoever confirms has requests that no copy can take.
    return (
      <section key="security" className="account-panel" aria-labelledby="account-security">
        <h2 id="account-security" ref={safety} tabIndex={-1}>{copy.security}</h2>
        <p role="alert" className="record-message" data-failed>{safetyMessage?.failed ? safetyMessage.text : errorText(failed)}</p>
        {strangerNote}
        {confirmation}
      </section>
    );
  }

  const { account, offered, confirmed } = view;
  const note = (text: Message | null) => <p role={text?.failed ? "alert" : "status"} className="record-message" data-failed={text?.failed || undefined}>{text?.text}</p>;

  return (
    <>
      <section key="records" className="account-panel" aria-labelledby="account-records">
        <h2 id="account-records" ref={title} tabIndex={-1}>{copy.title}</h2>
        {note(message)}
        {!offered ? <p>{copy.stopped}</p>
          : account?.current ? <p>{copy.on(day.format(account.agreed).replace(/\.$/u, ""))}</p>
          : view.full ? <p>{copy.noRoom}</p>
          : <><p>{account ? copy.newNotice : copy.ask}</p><AgreementTick account={owner} onAgreed={agreedNow} /></>}
        {view.erased ? <p>{copy.erased(day.format(view.erased).replace(/\.$/u, ""))}</p> : null}
        {account || view.erased ? (
          <>
            <h3>{copy.browsers}</h3>
            <p>{copy.browsersNote}</p>
            {view.signIns.length ? (
              <ul className="record-browsers">{view.signIns.map(signIn => (
                <li key={signIn.session}>
                  <div>
                    <p className="record-main">{deviceName(signIn.device, locale)}{signIn.own ? <span className="record-own">{copy.thisBrowser}</span> : null}</p>
                    <p>{copy.signedIn} {moment.format(signIn.started)}. {signIn.lastVisit ? `${copy.lastVisit} ${moment.format(signIn.lastVisit)}` : signIn.own ? null : copy.noVisitYet}</p>
                  </div>
                  {signIn.own ? null : (
                    <button type="button" className="account-action focus-ring" disabled={busy} aria-label={copy.endFor(deviceName(signIn.device, locale))}
                      onClick={() => void change({ action: "end-session", session: signIn.session }, copy.endedOne, "records")}>{copy.end}</button>
                  )}
                </li>
              ))}</ul>
            ) : <p>{copy.none}</p>}
            <details className="record-details">
              <summary className="focus-ring">{copy.visits} <span>{view.visits.length}</span></summary>
              {!confirmed && botUsername && [...view.visits, ...view.actions].some(({ place }) => place?.ip) ? (
                <div className="record-line">
                  <p>{copy.shortened}</p>
                  <button type="button" className="account-action focus-ring" disabled={busy} onClick={() => void onceConfirmed(() => title.current?.focus())}>{copy.showFull}</button>
                </div>
              ) : null}
              {view.visits.length ? <VisitList visits={view.visits} locale={locale} format={at => moment.format(at)} /> : <p>{copy.none}</p>}
            </details>
            <details className="record-details">
              <summary className="focus-ring">{copy.actions} <span>{view.actions.length}</span></summary>
              {view.actions.length ? <ActionList actions={view.actions} locale={locale} format={at => moment.format(at)} /> : <p>{copy.none}</p>}
            </details>
            {/* The older policy promised that one button deletes the records at once. */}
            {account && !account.current ? (
              <button type="button" className="account-action focus-ring" disabled={busy}
                onClick={() => void change({ action: "withdraw" }, copy.removed, "records")}>{copy.stop}</button>
            ) : null}
          </>
        ) : null}
        <a className="account-action focus-ring" href="/privacy">{copy.more}</a>
      </section>

      <section key="security" className="account-panel" aria-labelledby="account-security">
        <h2 id="account-security" ref={safety} tabIndex={-1}>{copy.security}</h2>
        {note(safetyMessage)}
        {strangerNote}
        {(asking || confirming || stranger) && !confirmed ? confirmation : null}
        <p>{copy.securityText}</p>
        <button type="button" className="account-action focus-ring" disabled={busy} onClick={() => void change({ action: "end-others" }, copy.endedOthers, "safety")}>{copy.endOthers}</button>
        <h3>{copy.deleteTitle}</h3>
        {/* After an older agreement, or none, everything goes at once. What an earlier account left behind has its own end. */}
        <p>{account?.current ? copy.deleteText : view.erased ? copy.deleteRest(day.format(view.erased).replace(/\.$/u, "")) : copy.deleteAtOnce}</p>
        {deleting ? (
          <div role="alert">
            <p className="record-main">{copy.deleteQuestion}</p>
            <button type="button" className="account-action record-danger focus-ring" disabled={busy} onClick={() => void change({ action: "delete" }, "", "safety")}>{copy.deleteYes}</button>
            <button type="button" ref={focusOnArrival} className="account-action focus-ring" onClick={() => { setDeleting(false); safety.current?.focus(); }}>{copy.cancel}</button>
          </div>
        ) : <button type="button" className="account-action record-danger focus-ring" disabled={busy} onClick={() => void onceConfirmed(() => setDeleting(true))}>{copy.deleteButton}</button>}
      </section>
    </>
  );
}
