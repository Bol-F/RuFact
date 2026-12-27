"use client";

import { useRef, useState } from "react";
import { recordWords } from "#src/modules/activity/copy/activity-copy.ts";
import { deviceName, placeName } from "#src/modules/activity/ui/record-names.ts";
import "#src/modules/activity/ui/records.css";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { endSignIns, eraseAccount, type SignInRequest } from "../client/admin-api.ts";
import { tashkentDates } from "../client/dates.ts";
import { useFreshPage } from "../client/fresh-page.ts";
import { accountsCopy } from "../copy/accounts-copy.ts";
import { adminCopy } from "../copy/admin-copy.ts";
import type { OpenedAccount } from "../domain/accounts.ts";
import { accountNote, personName, planText } from "./AccountList.tsx";
import { AdminBand } from "./AdminBand.tsx";
import "./admin.css";

const ENTRIES_SHOWN = 20;
const focusOnArrival = (button: HTMLButtonElement | null) => button?.focus();

/** Everything the site knows about one person who agreed to it. Null when the account is not there any more. */
export function AccountDetails({ account }: { account: OpenedAccount | null }) {
  useFreshPage();
  const { locale } = useLanguage();
  const copy = accountsCopy[locale];
  const back = { href: "/admin", text: copy.all };
  if (account) return <Opened opened={account} back={back} />;
  return (
    <div className="content-gutter account-page">
      <AdminBand back={back} title={copy.missing} section="accounts" />
      <p className="account-panel">{copy.missingText}</p>
    </div>
  );
}

/** Asks before something that cannot be taken back. The keyboard starts on the harmless answer. */
function Question({ text, yes, no, busy, onYes, onNo }: { text: string; yes: string; no: string; busy: boolean; onYes: () => void; onNo: () => void }) {
  return (
    <div className="admin-confirm" role="alert">
      <p>{text}</p>
      <button type="button" className="account-action focus-ring" disabled={busy} onClick={onYes}>{yes}</button>
      <button type="button" ref={focusOnArrival} className="account-action focus-ring" onClick={onNo}>{no}</button>
    </div>
  );
}

function Opened({ opened, back }: { opened: OpenedAccount; back: { href: string; text: string } }) {
  const { locale } = useLanguage();
  const copy = accountsCopy[locale], errors: Partial<Record<string, string>> = adminCopy[locale].errors;
  const { day, moment } = tashkentDates(locale);
  const [signIns, setSignIns] = useState(opened.signIns);
  const [asking, setAsking] = useState<"end-all" | "erase" | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const browsers = useRef<HTMLHeadingElement>(null);
  const { key, person, account, deleted, texts, own } = opened;
  const name = personName(person, copy), note = accountNote(opened, copy, day);
  const problem = (error: string) => ({ text: error === "missing" ? copy.stale : error === "other" ? copy.failed : errors[error] ?? copy.failed, failed: true });

  async function end(request: SignInRequest) {
    if (busy) return;
    setBusy(true);
    const { signIns: left, error } = await endSignIns(request);
    setBusy(false);
    setAsking(null);
    if (left) setSignIns(left);
    setMessage(error ? problem(error) : { text: request.action === "end-all" ? copy.endedAll : copy.endedOne, failed: false });
    // The button that was pressed may be gone by now.
    browsers.current?.focus();
  }

  async function erase() {
    if (busy) return;
    setBusy(true);
    const { error } = await eraseAccount(key);
    // A new account of the same person stays, so this page is still there.
    if (!error) { window.location.assign(account ? window.location.pathname : "/admin"); return; }
    setBusy(false);
    setAsking(null);
    setMessage(problem(error));
    browsers.current?.focus();
  }

  const cancel = () => {
    const button = `[data-ask="${asking}"]`;
    setAsking(null);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(button)?.focus());
  };

  return (
    <div className="content-gutter account-page">
      <AdminBand back={back} title={name} section="accounts" />
      <div className="admin-account">
        <div>
          <section className="account-panel" aria-labelledby="admin-person">
            <h2 id="admin-person">{copy.person}</h2>
            {note ? <p className="admin-note">{note}</p> : null}
            {!deleted ? null : asking === "erase" ? <Question text={copy.eraseQuestion} yes={copy.eraseYes} no={copy.cancel} busy={busy} onYes={() => void erase()} onNo={cancel} />
              : <button type="button" data-ask="erase" className="account-action record-danger focus-ring" onClick={() => setAsking("erase")}>{copy.erase}</button>}
            <dl className="admin-facts">
              <div><dt>Telegram ID</dt><dd>{person.id}</dd></div>
              <div><dt>{copy.username}</dt><dd>{person.username ? `@${person.username}` : copy.noUsername}</dd></div>
              <div><dt>{copy.lastSeen}</dt><dd>{moment((account ?? deleted!).lastSeen)}</dd></div>
              {account ? <div><dt>{copy.since}</dt><dd>{moment(account.agreed)}</dd></div> : null}
              <div><dt>{copy.plan}</dt><dd>{planText(opened.plan, copy, day)}</dd></div>
              {account ? <div><dt>{copy.saving}</dt><dd>{!texts ? copy.notSaving : account.saving ? copy.savingOn : copy.savingOff}</dd></div> : null}
            </dl>
          </section>

          <section className="account-panel" aria-labelledby="admin-browsers">
            <h2 id="admin-browsers" ref={browsers} tabIndex={-1}>{copy.browsers}</h2>
            <p role={message?.failed ? "alert" : "status"} className="record-message" data-failed={message?.failed || undefined}>{message?.text}</p>
            {signIns.length ? (
              <ul className="record-browsers">{signIns.map(signIn => {
                const device = deviceName(signIn.device, locale);
                return (
                  <li key={signIn.session}>
                    <div>
                      <p className="record-main">{device}</p>
                      <p>{recordWords[locale].actions["sign-in"]}: {moment(signIn.started)}</p>
                      {signIn.lastVisit ? <p>{copy.lastSeen}: {moment(signIn.lastVisit)}</p> : null}
                    </div>
                    {own ? null : (
                      <button type="button" className="account-action focus-ring" disabled={busy} aria-label={copy.endFor(device)}
                        onClick={() => void end({ action: "end-session", account: key, session: signIn.session })}>{copy.end}</button>
                    )}
                  </li>
                );
              })}</ul>
            ) : <p>{copy.noBrowsers}</p>}
            {/* Also without a browser in the list: a sign-in from before the agreement stands in no list. */}
            {!account ? null : own ? <p>{copy.own}</p>
              : asking === "end-all" ? <Question text={copy.endAllQuestion(name)} yes={copy.endAllYes} no={copy.cancel} busy={busy} onYes={() => void end({ action: "end-all", account: key })} onNo={cancel} />
              : <button type="button" data-ask="end-all" className="account-action focus-ring" onClick={() => setAsking("end-all")}>{copy.endAll}</button>}
          </section>

          <section className="account-panel" aria-labelledby="admin-cookies">
            <h2 id="admin-cookies">{copy.cookies}</h2>
            <p>{copy.cookiesText}</p>
            <dl className="admin-facts">
              <div><dt>rufact_session</dt><dd>{copy.signInCookie}</dd></div>
              <div><dt>rufact_agreed</dt><dd>{copy.agreedCookie}</dd></div>
              <div><dt>rufact_visits</dt><dd>{copy.visitsCookie}</dd></div>
              {own ? <div><dt>rufact_admin</dt><dd>{copy.adminCookie}</dd></div> : null}
            </dl>
          </section>
        </div>

        <div>
          <Activity opened={opened} />
          {texts ? (
            <>
              <section className="account-panel" aria-labelledby="admin-checks">
                <h2 id="admin-checks">{copy.checks}</h2>
                {texts.checks.length ? texts.checks.map(({ id, at, text }) => (
                  <details key={id} className="record-details admin-text">
                    <summary className="focus-ring"><time dateTime={new Date(at).toISOString()}>{moment(at)}</time><span>{text}</span></summary>
                    <p>{text}</p>
                  </details>
                )) : <p>{copy.noTexts}</p>}
              </section>
              <section className="account-panel" aria-labelledby="admin-chats">
                <h2 id="admin-chats">{copy.chats}</h2>
                {texts.chats.length ? texts.chats.map(({ id, at, turns }) => (
                  <details key={id} className="record-details admin-text">
                    <summary className="focus-ring"><time dateTime={new Date(at).toISOString()}>{moment(at)}</time><span>{turns[0].question}</span></summary>
                    {turns.map((turn, index) => (
                      <div key={index}>
                        <p className="record-main">{turn.question}</p>
                        {turn.reply ? <p><span className="sr-only">{copy.answer}: </span>{turn.reply.text}</p> : null}
                      </div>
                    ))}
                  </details>
                )) : <p>{copy.noTexts}</p>}
                {texts.closed ? <p>{copy.closed(texts.closed)}</p> : null}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Visits and actions in one list: when, what, from where and with which device. */
function Activity({ opened: { visits, actions } }: { opened: OpenedAccount }) {
  const { locale } = useLanguage();
  const copy = accountsCopy[locale], words = recordWords[locale];
  const { moment } = tashkentDates(locale);
  const [all, setAll] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const entries = [
    ...visits.map(({ at, page, place, device, locale: language }) => ({ at, what: `${copy.visit}: ${words.pages[page]}, ${language.toUpperCase()}`, place, device })),
    ...actions.map(({ at, kind, place, device }) => ({ at, what: words.actions[kind], place, device })),
  ].sort((a, b) => b.at - a.at);
  return (
    <section className="account-panel" aria-labelledby="admin-activity">
      <h2 id="admin-activity">{copy.activity}</h2>
      <p>{copy.activityNote}</p>
      {entries.length ? (
        <ol ref={list} className="record-list">{(all ? entries : entries.slice(0, ENTRIES_SHOWN)).map(({ at, what, place, device }, index) => (
          <li key={index} tabIndex={index === ENTRIES_SHOWN ? -1 : undefined}>
            <time dateTime={new Date(at).toISOString()}>{moment(at)}</time>
            <div>
              <p className="record-main">{what}</p>
              {place && device ? <p>{placeName(place, locale)}. {deviceName(device, locale)}</p> : null}
            </div>
          </li>
        ))}</ol>
      ) : <p>{copy.none}</p>}
      {entries.length > ENTRIES_SHOWN && !all ? (
        <button type="button" className="account-action focus-ring" onClick={() => {
          setAll(true);
          requestAnimationFrame(() => list.current?.querySelector<HTMLElement>("li[tabindex]")?.focus());
        }}>{copy.showAll(entries.length)}</button>
      ) : null}
    </section>
  );
}
