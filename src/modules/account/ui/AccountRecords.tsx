"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { localeTags } from "@/lib/i18n";
import { reloadForOtherAccount } from "../client/other-account.ts";
import { TelegramLogin, type TelegramReturn } from "./TelegramLogin.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { accountRequest, type AccountAnswer, type AccountRequest } from "#src/modules/activity/client/account-api.ts";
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
export function AccountRecords({ account: owner, keeper, botUsername, returned, onReturnUsed, onSignedOut }: {
  /** The account this page shows. Somebody else may sign in here while it is open, and nothing of theirs may appear on it. */
  account: number;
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

  const arrived = useEffectEvent((answer: AccountAnswer) => {
    if (view ? gone(answer) : isOther(answer)) return;
    if ("view" in answer) setView(answer.view);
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
    onSignedOut(deleted);
  }

  /** Says what happened next to the button that was pressed, which may be gone by then. True when the account is shown as the server changed it. */
  async function change(request: AccountRequest, done: string, where: "records" | "safety"): Promise<boolean> {
    if (busy || !view) return false;
    setBusy(true);
    const answer = await accountRequest({ ...request, id: owner });
    setBusy(false);
    // Stopping works at once, even when the server cannot be reached. The mark of somebody else who has signed in since stays.
    if (request.action === "withdraw" && !("error" in answer && answer.error === "account")) forgetVisits();
    const say = where === "records" ? setMessage : setSafetyMessage;
    if (gone(answer, request.action === "delete")) return false;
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
      return false;
    } else if ("error" in answer) {
      say({ text: errorText(answer.error), failed: true });
      // Somebody with a copy of the cookie may have used up the day. After a confirmation there are requests that no copy can take.
      if (answer.error === "busy" && request.action !== "agree") setAsking(true);
    }
    (where === "records" ? title : safety).current?.focus();
    return "view" in answer;
  }

  function askToConfirm() {
    setAsking(true);
    safety.current?.focus();
  }

  async function agree() {
    const details = await visitDetails("/account");
    if (!await change({ action: "agree", version: NOTICE_VERSION, ...details, locale }, "", "records")) return;
    setRefusedHere(false);
    setRefused(false);
  }

  async function refuse(no: boolean) {
    if (busy) return;
    if (no && recordsHere()) {
      // The other answer was given in another tab since this one was opened. This is the later one, but only for the same account.
      setBusy(true);
      const answer = await accountRequest();
      setBusy(false);
      if (gone(answer)) return;
      if (!("view" in answer)) {
        setMessage({ text: errorText("error" in answer ? answer.error : "other"), failed: true });
        title.current?.focus();
        return;
      }
      forgetVisits();
      setView({ ...answer.view, here: false });
    }
    setRefusedHere(no);
    setRefused(no);
    setMessage(null);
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

  const { account, offered, here, confirmed } = view;
  const canAsk = offered && keeper !== null;
  const answers = (
    <div className="record-answers">
      <button type="button" className="focus-ring" disabled={busy} onClick={() => void agree()}>{copy.agree}</button>
      <button type="button" className="focus-ring" disabled={busy} onClick={() => void refuse(true)}>{copy.refuse}</button>
    </div>
  );
  const note = (text: Message | null) => <p role={text?.failed ? "alert" : "status"} className="record-message" data-failed={text?.failed || undefined}>{text?.text}</p>;

  return (
    <>
      {canAsk || account ? (
        <section key="records" className="account-panel" aria-labelledby="account-records">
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
                <button type="button" className="account-action focus-ring" onClick={() => void refuse(false)}>{copy.askAgain}</button>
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

      <section key="security" className="account-panel" aria-labelledby="account-security">
        <h2 id="account-security" ref={safety} tabIndex={-1}>{copy.security}</h2>
        {note(safetyMessage)}
        {strangerNote}
        {(asking || confirming || stranger) && !confirmed ? confirmation : null}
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
