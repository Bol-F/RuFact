"use client";

import { useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { languageNames, localeTags } from "#src/shared/i18n/i18n.ts";
import { nothingPreviewed, previewed, subscribePreview } from "#src/modules/holidays/client/preview.ts";
import { decorationNames, suggestedNames } from "#src/modules/holidays/copy/holiday-copy.ts";
import {
  DECORATIONS, HOLIDAY_LOCALES, MAX_NAME_LENGTH, readHoliday,
  type Decoration, type Holiday, type HolidayField, type HolidayNames, type HolidayProblems,
} from "#src/modules/holidays/domain/holiday.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { adminCopy } from "../copy/admin-copy.ts";
import type { HolidayAnswer, HolidayRequest } from "../client/admin-api.ts";
import { keepDraft, keptDraft, noDraft, subscribeDraft, type HolidayFields } from "../client/draft.ts";

const FIELDS = ["decoration", ...HOLIDAY_LOCALES, "from", "to"] as const satisfies readonly HolidayField[];
const noNames: HolidayNames = { uz: "", ru: "", en: "" };
const emptyForm: HolidayFields = { decoration: null, names: noNames, from: "", to: "", on: true };
const sameNames = (a: HolidayNames, b: HolidayNames) => HOLIDAY_LOCALES.every(locale => a[locale].trim() === b[locale]);

/** Adds a holiday, or changes the one it was opened with. */
export function HolidayForm({ holiday, busy, onSave, onCancel, onPreview }: {
  holiday: Holiday | null;
  busy: boolean;
  onSave: (request: HolidayRequest) => Promise<HolidayAnswer>;
  onCancel: () => void;
  onPreview: (decoration: Decoration | null) => void;
}) {
  const { locale } = useLanguage();
  const copy = adminCopy[locale];
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const fields: HolidayFields = useSyncExternalStore(subscribeDraft, keptDraft, noDraft)?.fields ?? emptyForm;
  const { decoration, names, from, to, on } = fields;
  const [problems, setProblems] = useState<HolidayProblems>({});
  const preview = useSyncExternalStore(subscribePreview, previewed, nothingPreviewed);

  function fill(part: Partial<HolidayFields>) {
    keepDraft({ holiday, fields: { ...fields, ...part } });
  }

  function choose(next: Decoration) {
    // A suggested name follows the decoration until the admin writes something else.
    const untouched = sameNames(names, decoration ? suggestedNames[decoration] : noNames);
    fill({ decoration: next, names: untouched ? suggestedNames[next] : names });
  }

  function show(found: HolidayProblems) {
    setProblems(found);
    const first = FIELDS.find(field => found[field]);
    if (first) requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (holiday?.auto) return changeDates({ from, to });
    const read = readHoliday({ decoration, names, from, to, on });
    if ("problems" in read) return show(read.problems);
    setProblems({});
    const answer = await onSave({ action: "save", id: holiday?.id, holiday: read.holiday });
    if (answer.problems) show(answer.problems);
  }

  async function changeDates(dates: { from: string; to: string } | null) {
    if (!holiday) return;
    setProblems({});
    const answer = await onSave({ action: "dates", id: holiday.id, dates });
    if (answer.problems) show(answer.problems);
  }

  const problem = (field: HolidayField) => problems[field]
    ? <p className="admin-problem" id={`${id}-${field}-problem`}>{copy.problems[problems[field]]}</p> : null;
  const described = (field: HolidayField, hint?: string) =>
    ({ "aria-invalid": problems[field] ? true : undefined, "aria-describedby": problems[field] ? `${id}-${field}-problem` : hint });

  return (
    <form ref={form} className="admin-form" noValidate onSubmit={event => void submit(event)}>
      {holiday?.auto ? null : <><fieldset>
        <legend>{copy.decoration}</legend>
        <div className="admin-choices">
          {DECORATIONS.map(value => (
            <label key={value}>
              <input type="radio" name="decoration" value={value} checked={decoration === value} onChange={() => choose(value)} {...described("decoration")} />
              {decorationNames[locale][value]}
            </label>
          ))}
        </div>
        {problem("decoration")}
        <button type="button" className="account-action focus-ring" disabled={!decoration}
          onClick={() => onPreview(preview === decoration ? null : decoration)}>
          {decoration && preview === decoration ? copy.stop : copy.preview}
        </button>
      </fieldset>

      <fieldset>
        <legend>{copy.names}</legend>
        {HOLIDAY_LOCALES.map(value => (
          <div key={value} className="admin-field">
            <label htmlFor={`${id}-${value}`}>{languageNames[value]}</label>
            <input id={`${id}-${value}`} name={value} type="text" lang={localeTags[value]} autoComplete="off" maxLength={MAX_NAME_LENGTH}
              value={names[value]} onChange={event => fill({ names: { ...names, [value]: event.target.value } })} {...described(value)} />
            {problem(value)}
          </div>
        ))}
      </fieldset></>}

      <div className="admin-days">
        <div className="admin-field">
          <label htmlFor={`${id}-from`}>{copy.from}</label>
          <input id={`${id}-from`} name="from" type="date" value={from} onChange={event => fill({ from: event.target.value })} {...described("from", `${id}-days`)} />
          {problem("from")}
        </div>
        <div className="admin-field">
          <label htmlFor={`${id}-to`}>{copy.to}</label>
          <input id={`${id}-to`} name="to" type="date" min={from || undefined} value={to} onChange={event => fill({ to: event.target.value })} {...described("to", `${id}-days`)} />
          {problem("to")}
        </div>
        <p id={`${id}-days`}>{copy.daysNote}</p>
      </div>

      {holiday?.auto ? null : <label className="admin-switch">
        {copy.show}
        <input type="checkbox" role="switch" checked={on} onChange={event => fill({ on: event.target.checked })} />
      </label>}

      <div className="admin-actions">
        <button type="submit" className="account-primary focus-ring" disabled={busy}>{copy.save}</button>
        {holiday?.auto === "changed" ? <button type="button" className="account-action focus-ring" disabled={busy} onClick={() => void changeDates(null)}>{copy.usualDates}</button> : null}
        {holiday ? <button type="button" className="account-action focus-ring" onClick={onCancel}>{copy.cancel}</button> : null}
      </div>
    </form>
  );
}
