"use client";

import { useRef, useState } from "react";
import { ACTION_KINDS, MAX_ACTIONS, MAX_VISITS } from "#src/modules/activity/domain/activity.ts";
import { recordWords } from "#src/modules/activity/copy/activity-copy.ts";
import { ActionList, deviceName, VisitList } from "#src/modules/activity/ui/RecordList.tsx";
import "#src/modules/activity/ui/records.css";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { endSignIns, type SignInRequest } from "../client/admin-api.ts";
import { tashkentDates } from "../client/dates.ts";
import { useFreshPage } from "../client/fresh-page.ts";
import { accountsCopy } from "../copy/accounts-copy.ts";
import { adminCopy } from "../copy/admin-copy.ts";
import type { OpenedAccount } from "../domain/accounts.ts";
import { personName, planText } from "./AccountList.tsx";
import { AdminBand } from "./AdminBand.tsx";
import "./admin.css";

const focusOnArrival = (button: HTMLButtonElement | null) => button?.focus();

/** Everything the site knows about one person who agreed to it. Null when the account is not there any more. */
export function AccountDetails({ account }: { account: OpenedAccount | null }) {
  useFreshPage();
  const { locale } = useLanguage();
  const copy = accountsCopy[locale];
  const back = { href: "/admin/accounts", text: copy.all };
  if (account) return <Opened account={account} back={back} />;
  return (
    <div className="content-gutter account-page">
      <AdminBand back={back} title={copy.missing} section="accounts" />
      <p className="account-panel">{copy.missingText}</p>
    </div>
  );
}

function Opened({ account, back }: { account: OpenedAccount; back: { href: string; text: string } }) {
  const { locale } = useLanguage();
  const copy = accountsCopy[locale], errors: Partial<Record<string, string>> = adminCopy[locale].errors;
  const { day, moment } = tashkentDates(locale);
  const [signIns, setSignIns] = useState(account.signIns);
  const [asking, setAsking] = useState(false);
  const [allEnded, setAllEnded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const browsers = useRef<HTMLHeadingElement>(null);
  const { person, visits, actions } = account;
  const name = personName(person, copy);

  async function end(request: SignInRequest) {
    if (busy) return;
    setBusy(true);
    const answer = await endSignIns(request);
    setBusy(false);
    setAsking(false);
    if (answer.signIns) setSignIns(answer.signIns);
    const { error } = answer;
    if (!error && request.action === "end-all") setAllEnded(true);
    setMessage(!error ? { text: request.action === "end-all" ? copy.endedAll : copy.endedOne, failed: false }
      : { text: error === "missing" ? copy.gone : error === "other" ? copy.failed : errors[error] ?? copy.failed, failed: true });
    // The button that was pressed may be gone by now.
    browsers.current?.focus();
  }

  return (
    <div className="content-gutter account-page">
      <AdminBand back={back} title={name} section="accounts" />
      <div className="admin-account">
        <div>
          <section className="account-panel" aria-labelledby="admin-person">
            <h2 id="admin-person">{copy.person}</h2>
            {account.current ? null : <p>{copy.older}</p>}
            <dl className="admin-facts">
              <div><dt>Telegram ID</dt><dd>{person.id}</dd></div>
              <div><dt>{copy.username}</dt><dd>{person.username ? `@${person.username}` : copy.noUsername}</dd></div>
              <div><dt>{copy.lastVisit}</dt><dd>{moment(account.lastVisit)}</dd></div>
              <div><dt>{copy.since}</dt><dd>{moment(account.since)}</dd></div>
              <div><dt>{copy.plan}</dt><dd>{planText(account.plan, copy, day)}</dd></div>
              <div><dt>{copy.history}</dt><dd>{account.historyOn === null ? copy.noHistory : account.historyOn ? copy.historyOn : copy.historyOff}</dd></div>
            </dl>
            <p>{copy.personNote}</p>
          </section>

          <section className="account-panel" aria-labelledby="admin-browsers">
            <h2 id="admin-browsers" ref={browsers} tabIndex={-1}>{copy.browsers}</h2>
            <p role={message?.failed ? "alert" : "status"} className="record-message" data-failed={message?.failed || undefined}>{message?.text}</p>
            <p>{copy.browsersNote}</p>
            {signIns.length ? (
              <ul className="record-browsers">{signIns.map(signIn => {
                const device = deviceName(signIn.device, locale);
                return (
                  <li key={signIn.session}>
                    <div>
                      <p className="record-main">{device}</p>
                      <p>{recordWords[locale].actions["sign-in"]}: {moment(signIn.started)}</p>
                      {signIn.lastVisit ? <p>{copy.lastVisit}: {moment(signIn.lastVisit)}</p> : null}
                    </div>
                    {account.own ? null : (
                      <button type="button" className="account-action focus-ring" disabled={busy} aria-label={copy.endFor(device)}
                        onClick={() => void end({ action: "end-session", account: account.key, session: signIn.session })}>{copy.end}</button>
                    )}
                  </li>
                );
              })}</ul>
            ) : <p>{copy.noBrowsers}{allEnded || account.own ? null : ` ${copy.hiddenBrowsers}`}</p>}
            {account.own ? <p>{copy.own}</p> : asking ? (
              <div className="admin-confirm" role="alert">
                <p>{copy.endAllQuestion(name)}</p>
                <button type="button" className="account-action focus-ring" disabled={busy} onClick={() => void end({ action: "end-all", account: account.key })}>{copy.endAllYes}</button>
                <button type="button" ref={focusOnArrival} className="account-action focus-ring" onClick={() => { setAsking(false); browsers.current?.focus(); }}>{copy.cancel}</button>
              </div>
            ) : <button type="button" className="account-action focus-ring" onClick={() => setAsking(true)}>{copy.endAll}</button>}
          </section>

          <section className="account-panel" aria-labelledby="admin-cookies">
            <h2 id="admin-cookies">{copy.cookies}</h2>
            <p>{copy.cookiesText}</p>
            <dl className="admin-facts">
              <div><dt>rufact_session</dt><dd>{copy.signInCookie}</dd></div>
              <div><dt>rufact_visits</dt><dd>{copy.visitsCookie}</dd></div>
              {account.own ? <div><dt>rufact_admin</dt><dd>{copy.adminCookie}</dd></div> : null}
            </dl>
          </section>
        </div>

        <div>
          <section className="account-panel" aria-labelledby="admin-visits">
            <h2 id="admin-visits">{copy.visits}: {visits.length}</h2>
            {visits.length === MAX_VISITS ? <p>{copy.lastOnly(MAX_VISITS)}</p> : null}
            {visits.length ? <VisitList visits={visits} locale={locale} format={moment} /> : <p>{copy.none}</p>}
          </section>
          <section className="account-panel" aria-labelledby="admin-actions">
            <h2 id="admin-actions">{copy.actions}: {actions.length}</h2>
            {actions.length === MAX_ACTIONS ? <p>{copy.lastOnly(MAX_ACTIONS)}</p> : null}
            {actions.length ? (
              <>
                <dl className="admin-facts admin-counts">{ACTION_KINDS.map(kind => ({ kind, count: actions.filter(action => action.kind === kind).length }))
                  .filter(({ count }) => count).map(({ kind, count }) => <div key={kind}><dt>{recordWords[locale].actions[kind]}</dt><dd>{count}</dd></div>)}</dl>
                <ActionList actions={actions} locale={locale} format={moment} />
              </>
            ) : <p>{copy.none}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
