"use client";

import { useState } from "react";
import { erasedAt, type Person } from "#src/modules/activity/domain/activity.ts";
import { deviceName, placeName } from "#src/modules/activity/ui/record-names.ts";
import type { Entitlement } from "#src/modules/billing/domain/plans.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { tashkentDates } from "../client/dates.ts";
import { useFreshPage } from "../client/fresh-page.ts";
import { accountsCopy } from "../copy/accounts-copy.ts";
import { adminCopy } from "../copy/admin-copy.ts";
import { findAccounts, type AccountOpening, type ListedAccount, type OpenedAccount } from "../domain/accounts.ts";
import { AdminBand } from "./AdminBand.tsx";
import "./admin.css";

type Copy = (typeof accountsCopy)["en"];
export const personName = ({ name, username, id }: Person, copy: Copy) => name ?? (username ? `@${username}` : copy.unnamed(id));
export const planText = (plan: Entitlement | null, copy: Copy, day: (at: number) => string) =>
  plan ? copy.until(plan.plan.charAt(0).toUpperCase() + plan.plan.slice(1), day(plan.expiresAt)) : copy.free;
/** What is out of the ordinary with an account, or null. */
export const accountNote = ({ account, deleted }: Pick<OpenedAccount, "account" | "deleted">, copy: Copy, day: (at: number) => string) =>
  deleted ? (account ? copy.returned : copy.gone)(day(deleted.at), day(erasedAt(deleted))) : account?.current ? null : copy.older;

export function AccountList({ accounts, openings, offered }: { accounts: ListedAccount[]; openings: AccountOpening[]; offered: boolean }) {
  useFreshPage();
  const { locale } = useLanguage();
  const copy = accountsCopy[locale];
  const { day, moment } = tashkentDates(locale);
  const [query, setQuery] = useState("");
  const found = findAccounts(accounts, query);
  const byKey = new Map(accounts.map(account => [account.key, account]));

  return (
    <div className="content-gutter account-page">
      <AdminBand back={{ href: "/account", text: adminCopy[locale].back }} title={copy.accounts} intro={copy.intro} section="accounts" />
      <section className="account-panel admin-people" aria-label={copy.accounts}>
        {offered ? null : <p className="admin-problem">{copy.off}</p>}
        {accounts.length ? (
          <>
            <div className="admin-field admin-search">
              <label htmlFor="admin-search">{copy.find}</label>
              <input id="admin-search" type="search" autoComplete="off" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} />
            </div>
            <p role="status">{found.length ? copy.count(found.length) : copy.noMatch}</p>
            <ul>{found.map(entry => {
              const { key, person, plan, last } = entry, note = accountNote(entry, copy, day);
              return (
                <li key={key}>
                  <div>
                    <a className="focus-ring" href={`/admin/accounts/${key}`}>{personName(person, copy)}</a>
                    <p>{person.username ? `@${person.username}, ` : null}ID {person.id}</p>
                  </div>
                  <div>
                    <p>{copy.lastSeen}: {moment((entry.account ?? entry.deleted!).lastSeen)}</p>
                    <p>{planText(plan, copy, day)}</p>
                  </div>
                  <div>
                    {last?.place ? <p>{placeName(last.place, locale)}</p> : null}
                    {last?.device ? <p>{deviceName(last.device, locale)}</p> : null}
                  </div>
                  {note ? <p className="admin-note">{note}</p> : null}
                </li>
              );
            })}</ul>
          </>
        ) : <p>{copy.nobody}</p>}
      </section>

      {openings.length ? (
        <details className="account-panel admin-fold admin-log">
          <summary className="focus-ring"><h2>{copy.openings}</h2></summary>
          <p>{copy.openingsNote}</p>
          <ol>{openings.map(({ day: opened, account }) => {
            const known = byKey.get(account);
            return (
              <li key={`${opened}-${account}`}>
                {/* Midday, so that the day stays the same in Tashkent. */}
                <time dateTime={opened}>{day(Date.parse(`${opened}T12:00:00+05:00`))}</time>
                <span>{known ? personName(known.person, copy) : copy.notListed}</span>
              </li>
            );
          })}</ol>
        </details>
      ) : null}
    </div>
  );
}
