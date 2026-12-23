"use client";

import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import { localeTags } from "@/lib/i18n";
import { nothingPreviewed, previewed, setPreview, subscribePreview } from "#src/modules/holidays/client/preview.ts";
import { setSchedule } from "#src/modules/holidays/client/schedule.ts";
import { decorationNames } from "#src/modules/holidays/copy/holiday-copy.ts";
import { holidayStatus, type Decoration, type Holiday } from "#src/modules/holidays/domain/holiday.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { changeHolidays, type HolidayRequest } from "../client/admin-api.ts";
import { keepDraft, keptDraft, noDraft, subscribeDraft } from "../client/draft.ts";
import { adminCopy } from "../copy/admin-copy.ts";
import type { AdminLogEntry } from "../domain/admin-log.ts";
import { HolidayForm } from "./HolidayForm.tsx";
import "./admin.css";

function previewOnPage(decoration: Decoration | null) {
  setPreview(decoration);
  // Decorations are drawn at the top of the page, so go where they can be seen.
  if (decoration) window.scrollTo({ top: 0 });
}

/** The question replaces the button that was pressed, so the keyboard moves to the harmless answer. */
const focusOnArrival = (button: HTMLButtonElement | null) => button?.focus();

export function AdminPanel({ holidays: initial, log: initialLog, today }: { holidays: Holiday[]; log: AdminLogEntry[]; today: string }) {
  const { locale } = useLanguage();
  const copy = adminCopy[locale];
  const router = useRouter();
  const [holidays, setHolidays] = useState(initial);
  const [log, setLog] = useState(initialLog);
  const [removing, setRemoving] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const formTitle = useRef<HTMLHeadingElement>(null);
  const preview = useSyncExternalStore(subscribePreview, previewed, nothingPreviewed);
  const editing = useSyncExternalStore(subscribeDraft, keptDraft, noDraft)?.holiday ?? null;

  // Browsers without Uzbek month names print "M12"; a numeric date is readable everywhere.
  const language = locale === "uz" ? "en-GB" : localeTags[locale];
  const day = new Intl.DateTimeFormat(language, { dateStyle: locale === "uz" ? "short" : "long", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(language, { dateStyle: locale === "uz" ? "short" : "medium", timeStyle: "short", timeZone: "Asia/Tashkent" });

  async function change(request: HolidayRequest) {
    const pressed = document.activeElement;
    setBusy(true);
    setMessage(null);
    const answer = await changeHolidays(request);
    setBusy(false);
    // An answer can be slow. Meanwhile the admin may have opened another holiday in the form, or gone on typing.
    const draft = keptDraft();
    let movedOn = document.activeElement !== pressed && document.activeElement !== document.body;
    if (answer.holidays) {
      setHolidays(answer.holidays);
      if (answer.log) setLog(answer.log);
      // The admin's own pages follow at once. For everybody else the server has the public file built again.
      setSchedule(answer.holidays);
      // Without this, going back to the panel later would bring up the list from before the change.
      router.refresh();
      setMessage({ text: request.action === "remove" ? copy.removed : copy.saved, failed: false });
      if (request.action === "save" && draft?.holiday?.id === request.id) {
        openForm(null);
        // Whatever had the keyboard in that form is gone with it.
        movedOn = false;
      }
      // Otherwise the next "Save" would undo this switch.
      if (request.action === "switch" && draft?.holiday?.id === request.id) {
        keepDraft({ ...draft, fields: { ...draft.fields, on: request.on } });
      }
    } else if (!answer.problems) {
      const texts: Partial<Record<string, string>> = copy.errors;
      setMessage({ text: texts[answer.error ?? "other"] ?? copy.errors.other, failed: true });
    }
    // The message stands at the top of the list, which on a phone is far above the form. A failure always has to be seen; a
    // success does not take the keyboard from somebody who is typing, and a switch shows its own answer.
    if (!answer.problems && (!answer.holidays || (request.action !== "switch" && !movedOn))) listTitle.current?.focus();
    return answer;
  }

  /** An empty form, or one filled with a holiday. The key makes React start it afresh. */
  function openForm(holiday: Holiday | null) {
    keepDraft(holiday && { holiday, fields: holiday });
    setFormKey(key => key + 1);
  }

  async function remove(holiday: Holiday) {
    const answer = await change({ action: "remove", id: holiday.id });
    setRemoving(null);
    if (answer.holidays && keptDraft()?.holiday?.id === holiday.id) openForm(null);
  }

  return (
    <div className="content-gutter account-page">
      <div className="page-band page-band--overlap">
        {/* A full page load, so that the account page is rendered fresh. */}
        <a className="focus-ring" href="/account"><ArrowLeft size={15} aria-hidden="true" />{copy.back}</a>
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </div>

      <div className="admin-sheets">
        <section className="account-panel admin-list" aria-labelledby="admin-holidays">
          <h2 id="admin-holidays" ref={listTitle} tabIndex={-1}>{copy.holidays}</h2>
          <p role={message?.failed ? "alert" : "status"} className="admin-message" data-failed={message?.failed || undefined}>{message?.text}</p>
          {holidays.length ? (
            <ul>{holidays.map(holiday => {
              const status = holidayStatus(holiday, holidays, today);
              const name = holiday.names[locale];
              return (
                <li key={holiday.id} data-status={status}>
                  <div className="admin-row">
                    <div>
                      <h3>{name}</h3>
                      <p className="admin-status">{copy.status[status]}</p>
                    </div>
                    <label className="admin-switch">
                      <span className="sr-only">{copy.showFor(name)}</span>
                      {/* Not disabled while busy: that would take the keyboard's place on the page away. */}
                      <input type="checkbox" role="switch" checked={holiday.on}
                        onChange={event => { if (!busy) void change({ action: "switch", id: holiday.id, on: event.target.checked }); }} />
                    </label>
                  </div>
                  {/* The server and the browser may put different spaces around the dash. */}
                  <p suppressHydrationWarning>{day.formatRange(Date.parse(holiday.from), Date.parse(holiday.to))}</p>
                  <p>{decorationNames[locale][holiday.decoration]}</p>
                  {removing === holiday.id ? (
                    <div className="admin-confirm" role="alert">
                      <p>{copy.confirmRemove(name)}</p>
                      <button type="button" className="account-action focus-ring" disabled={busy} onClick={() => void remove(holiday)}>{copy.yesRemove}</button>
                      <button type="button" ref={focusOnArrival} className="account-action focus-ring" onClick={event => {
                        const item = event.currentTarget.closest("li");
                        setRemoving(null);
                        requestAnimationFrame(() => item?.querySelector<HTMLElement>("[data-remove]")?.focus());
                      }}>{copy.cancel}</button>
                    </div>
                  ) : (
                    <div className="admin-actions">
                      <button type="button" className="account-action focus-ring"
                        aria-label={`${preview === holiday.decoration ? copy.stop : copy.preview}: ${name}`}
                        onClick={() => previewOnPage(preview === holiday.decoration ? null : holiday.decoration)}>
                        {preview === holiday.decoration ? copy.stop : copy.preview}
                      </button>
                      <button type="button" className="account-action focus-ring" aria-label={`${copy.change}: ${name}`}
                        onClick={() => { openForm(holiday); formTitle.current?.focus(); }}>{copy.change}</button>
                      <button type="button" data-remove className="account-action focus-ring" aria-label={`${copy.remove}: ${name}`}
                        onClick={() => setRemoving(holiday.id)}>{copy.remove}</button>
                    </div>
                  )}
                </li>
              );
            })}</ul>
          ) : <p>{copy.none}</p>}
        </section>

        <section className="account-panel admin-editor" aria-labelledby="admin-form">
          <h2 id="admin-form" ref={formTitle} tabIndex={-1}>{editing ? copy.changeTitle : copy.add}</h2>
          <HolidayForm key={formKey} holiday={editing} busy={busy} onSave={change} onPreview={previewOnPage}
            onCancel={() => { openForm(null); formTitle.current?.focus(); }} />
        </section>

        {log.length ? (
          <section className="account-panel admin-log" aria-labelledby="admin-log">
            <h2 id="admin-log">{copy.log}</h2>
            <ol>{log.map(entry => (
              <li key={`${entry.at}-${entry.action}`}>
                <time dateTime={new Date(entry.at).toISOString()}>{time.format(entry.at)}</time>
                <span>{copy.actions[entry.action]}{entry.names ? `: ${entry.names[locale]}` : null}</span>
              </li>
            ))}</ol>
          </section>
        ) : null}
      </div>
    </div>
  );
}
