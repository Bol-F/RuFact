"use client";

import { useState } from "react";
import type { Person } from "#src/modules/activity/domain/activity.ts";
import type { Entitlement } from "#src/modules/billing/domain/plans.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { tashkentDates } from "../client/dates.ts";
import { useFreshPage } from "../client/fresh-page.ts";
import { accountsCopy } from "../copy/accounts-copy.ts";
import { adminCopy } from "../copy/admin-copy.ts";
import { findAccounts, type AccountOpening, type ListedAccount } from "../domain/accounts.ts";
import { AdminBand } from "./AdminBand.tsx";
import "./admin.css";

type Copy = (typeof accountsCopy)["en"];
export const personName = ({ name, username, id }: Person, copy: Copy) => name ?? (username ? `@${username}` : copy.unnamed(id));
export const planText = (plan: Entitlement | null, copy: Copy, day: (at: number) => string) =>
  plan ? copy.until(plan.plan.charAt(0).toUpperCase() + plan.plan.slice(1), day(plan.expiresAt)) : copy.free;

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
      <div className="admin-sheets">
        <section className="account-panel admin-people" aria-label={copy.accounts}>
          {offered ? null : <p className="admin-problem">{copy.off}</p>}
          {accounts.length ? (
            <>
              <div className="admin-field admin-search">
                <label htmlFor="admin-search">{copy.find}</label>
                <input id="admin-search" type="search" autoComplete="off" spellCheck={false} value={query} onChange={event => setQuery(event.target.value)} />
              </div>
              <p role="status">{found.length ? copy.count(found.length) : copy.noMatch}</p>
              <ul>{found.map(account => (
                <li key={account.key}>
                  <div>
                    <a className="focus-ring" href={`/admin/accounts/${account.key}`}>{personName(account.person, copy)}</a>
                    <p>{account.person.username ? `@${account.person.username}, ` : null}ID {account.person.id}</p>
                  </div>
                  <div>
                    <p>{copy.lastVisit}: {moment(account.lastVisit)}</p>
                    <p>{planText(account.plan, copy, day)}</p>
                  </div>
                </li>
              ))}</ul>
            </>
          ) : <p>{copy.nobody}</p>}
        </section>

        <section className="account-panel admin-log" aria-labelledby="admin-openings">
          <h2 id="admin-openings">{copy.openings}</h2>
          <p>{copy.openingsNote}</p>
          {openings.length ? (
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
          ) : <p>{copy.noOpenings}</p>}
        </section>
      </div>
    </div>
  );
}
