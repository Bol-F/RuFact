"use client";

import { useEffect, useRef, useState } from "react";
import { localeTags } from "@/lib/i18n";
import { reloadForOtherAccount } from "../client/other-account.ts";
import { TelegramLogin, type TelegramReturn } from "./TelegramLogin.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { accountRequest, type AccountRequest } from "#src/modules/activity/client/account-api.ts";
import { forgetVisits, recordsHere, refusedHere, setRefusedHere, visitDetails, visitDue } from "#src/modules/activity/client/visits.ts";
import { activityCopy, type Keeper } from "#src/modules/activity/copy/activity-copy.ts";
import type { AccountView } from "#src/modules/activity/domain/account-view.ts";
import { NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";
import { ActionList, deviceName, VisitList } from "#src/modules/activity/ui/RecordList.tsx";
import "#src/modules/activity/ui/records.css";

type Message = { text: string; failed?: boolean };
const focusOnArrival = (button: HTMLButtonElement | null) => button?.focus();

/**
 * What the site knows about this account's visits and browsers, the question whether it may, and the two buttons that need
 * a fresh confirmation: signing out elsewhere and deleting the account.
 */
export function AccountRecords({ keeper, botUsername, returned, onReturnUsed, onSignedOut }: {
  keeper: Keeper | null;
  botUsername: string | null;
  /** The person has just come back from Telegram, already signed in here. */
  returned: TelegramReturn;
  onReturnUsed: () => void;
  onSignedOut: (deleted: boolean) => void;
}) {
  const { locale } = useLanguage();
  const copy = activityCopy[locale];
  const [view, setView] = useState<AccountView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [refused, setRefused] = useState(refusedHere);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [safetyMessage, setSafetyMessage] = useState<Message | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  /** Raised to read the account again. */
  const [reads, setReads] = useState(0);
  const title = useRef<HTMLHeadingElement>(null), safety = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    void accountRequest().then(answer => {
      if (!current) return;
      if ("view" in answer) setView(answer.view);
      else setFailed("error" in answer ? answer.error : null);
    });
    return () => { current = false; };
  }, [reads]);

  const confirming = returned && view && returned.data.id === String(view.id) ? returned : null;
  // Telegram may be open in another account than this page. Only for a way back that began here: the data is not checked yet.
  const stranger = returned?.purpose === "confirm" && view && !confirming ? returned.data : null;
  useEffect(() => { if (stranger) safety.current?.focus(); }, [stranger]);

  // Browsers without Uzbek month names print "M12"; a numeric date is readable everywhere.
  const language = locale === "uz" ? "en-GB" : localeTags[locale];
  const style = locale === "uz" ? "short" as const : "medium" as const;
  const moment = new Intl.DateTimeFormat(language, { dateStyle: style, timeStyle: "short" });
  const day = new Intl.DateTimeFormat(language, { dateStyle: style });

  const errorText = (error: string) => (copy.errors as Partial<Record<string, string>>)[error] ?? copy.errors.other;

  /** Telegram may have confirmed in another tab meanwhile. The server is asked first, and only then the person. */
  async function onceConfirmed(then: () => void) {
    if (busy || !view) return;
    if (!view.confirmed) {
      setBusy(true);
      const answer = await accountRequest();
      setBusy(false);
      if ("signedOut" in answer) { leave(false); return; }
      if ("view" in answer && answer.view.id !== view.id) { reloadForOtherAccount(); return; }
      if (!("view" in answer) || !answer.view.confirmed) { askToConfirm(); return; }
      setView(answer.view);
      setAsking(false);
    }
    then();
  }

  /** Nothing of the account stays on the screen. */
  function leave(deleted: boolean) {
    setView(null);
    onSignedOut(deleted);
  }

  /** Says what happened next to the button that was pressed, which may be gone by then. */
  async function change(request: AccountRequest, done: string, where: "records" | "safety") {
    if (busy || !view) return;
    setBusy(true);
    const answer = await accountRequest({ ...request, id: view.id });
    setBusy(false);
    // Stopping works at once, even when the server cannot be reached. The mark of somebody else who has signed in since stays.
    if (request.action === "withdraw" && !("error" in answer && answer.error === "account")) forgetVisits();
    const say = where === "records" ? setMessage : setSafetyMessage;
    if ("signedOut" in answer) { leave(request.action === "delete"); return; }
    if ("view" in answer) {
      setView(answer.view);
      say({ text: done });
    } else if (answer.error === "account") {
      reloadForOtherAccount();
      return;
    } else if (answer.error === "confirm") {
      // The ten minutes ran out on the open page. Loaded again, it also shows shortened addresses.
      say(null);
      setDeleting(false);
      setReads(count => count + 1);
      askToConfirm();
      return;
    } else {
      say({ text: errorText(answer.error), failed: true });
    }
    (where === "records" ? title : safety).current?.focus();
  }

  function askToConfirm() {
    setAsking(true);
    safety.current?.focus();
  }

  async function agree() {
    const details = await visitDetails("/account");
    await change({ action: "agree", version: NOTICE_VERSION, ...details, locale }, "", "records");
    setRefusedHere(false);
    setRefused(false);
  }

  function refuse(no: boolean) {
    setRefusedHere(no);
    setRefused(no);
    setMessage(null);
    // The other answer may have been given in another tab since this one was opened. This is the later one.
    if (no && recordsHere()) { forgetVisits(); setReads(count => count + 1); }
    title.current?.focus();
  }

  if (!view) return failed ? <p role="alert" className="account-error">{errorText(failed)}</p> : null;

  const { account, offered, here, confirmed } = view;
  const canAsk = offered && keeper !== null;
  const answers = (
    <div className="record-answers">
      <button type="button" className="focus-ring" disabled={busy} onClick={() => void agree()}>{copy.agree}</button>
      <button type="button" className="focus-ring" disabled={busy} onClick={() => refuse(true)}>{copy.refuse}</button>
    </div>
  );
  const note = (text: Message | null) => <p role={text?.failed ? "alert" : "status"} className="record-message" data-failed={text?.failed || undefined}>{text?.text}</p>;

  return (
    <>
      {canAsk || account ? (
        <section className="account-panel" aria-labelledby="account-records">
          <h2 id="account-records" ref={title} tabIndex={-1}>{canAsk && !account && !refused ? copy.question : copy.title}</h2>
          {note(message)}
          {/* Three states ask: never agreed, agreed to an older notice, agreed, but this browser has no mark (another one, or signed out since). */}
          {canAsk && !here && !refused ? account?.current ? (
            <><p>{copy.otherBrowser}</p><p>{copy.wholeAccount}</p>{answers}</>
          ) : (
            <>
              {account ? <p>{copy.newNotice}</p> : null}
              <p>{copy.what}</p>
              <p>{copy.why}</p>
              <p>{copy.who(keeper)}</p>
              <p>{copy.howLong} {copy.free}</p>
              {answers}
            </>
          ) : null}
          {canAsk && !here && refused ? (
            <>
              <div className="record-line">
                <p>{copy.refused}</p>
                <button type="button" className="account-action focus-ring" onClick={() => refuse(false)}>{copy.askAgain}</button>
              </div>
              {account?.current ? <p>{copy.wholeAccount}</p> : null}
            </>
          ) : null}
          {here && offered && account ? <p>{copy.on(day.format(account.agreed))}</p> : null}
          {account && !offered ? <p>{copy.stopped}</p> : null}

          {account ? (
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
                {!confirmed && botUsername && view.visits.some(({ place }) => place.ip) ? (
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
              <button type="button" className="account-action focus-ring" disabled={busy}
                onClick={() => void change({ action: "withdraw" }, copy.removed, "records")}>{copy.stop}</button>
            </>
          ) : null}
          {canAsk || account ? <a className="account-action focus-ring" href="/privacy">{copy.more}</a> : null}
        </section>
      ) : null}

      <section className="account-panel" aria-labelledby="account-security">
        <h2 id="account-security" ref={safety} tabIndex={-1}>{copy.security}</h2>
        {note(safetyMessage)}
        {stranger ? <p role="alert" className="record-message" data-failed>{copy.otherAccount(stranger.first_name || stranger.id, view.id)}</p> : null}
        {(asking || confirming || stranger) && !confirmed && botUsername ? (
          <div className="record-confirm">
            <h3>{copy.confirmTitle}</h3>
            <p>{copy.confirmText}</p>
            <TelegramLogin botUsername={botUsername} purpose="confirm" returned={confirming} onUsed={onReturnUsed}
              onSignedIn={() => { visitDue(); setAsking(false); setSafetyMessage({ text: copy.confirmed }); setReads(count => count + 1); safety.current?.focus(); }}
              onError={() => setSafetyMessage({ text: copy.errors.other, failed: true })} />
          </div>
        ) : null}
        <p>{copy.securityText}</p>
        <button type="button" className="account-action focus-ring" disabled={busy} onClick={() => void change({ action: "end-others" }, copy.endedOthers, "safety")}>{copy.endOthers}</button>
        <h3>{copy.deleteTitle}</h3>
        <p>{copy.deleteText}</p>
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
