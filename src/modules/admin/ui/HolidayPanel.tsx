"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { localeTags } from "#src/shared/i18n/i18n.ts";
import { nothingPreviewed, previewed, setPreview, subscribePreview } from "#src/modules/holidays/client/preview.ts";
import { setSchedule } from "#src/modules/holidays/client/schedule.ts";
import { decorationNames } from "#src/modules/holidays/copy/holiday-copy.ts";
import { holidayStatus, type Decoration, type Holiday } from "#src/modules/holidays/domain/holiday.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { changeHolidays, type HolidayRequest } from "../client/admin-api.ts";
import { tashkentDates } from "../client/dates.ts";
import { keepDraft, keptDraft, noDraft, subscribeDraft } from "../client/draft.ts";
import { adminCopy } from "../copy/admin-copy.ts";
import type { AdminLogEntry } from "../domain/admin-log.ts";
import { AdminBand } from "./AdminBand.tsx";
import { HolidayForm } from "./HolidayForm.tsx";
import "./admin.css";

function previewOnPage(decoration: Decoration | null) {
  setPreview(decoration);
  // Decorations are drawn at the top of the page, so go where they can be seen.
  if (decoration) window.scrollTo({ top: 0 });
}

/** The question replaces the button that was pressed, so the keyboard moves to the harmless answer. */
const focusOnArrival = (button: HTMLButtonElement | null) => button?.focus();

/** The holidays of the calendar and the admin's own. What is seldom needed stays folded. */
export function HolidayPanel({ holidays: initial, log: initialLog, today }: { holidays: Holiday[]; log: AdminLogEntry[]; today: string }) {
  const { locale } = useLanguage();
  const copy = adminCopy[locale];
  const router = useRouter();
  const [holidays, setHolidays] = useState(initial);
  const [log, setLog] = useState(initialLog);
  const [removing, setRemoving] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [formOpen, setFormOpen] = useState(() => keptDraft() !== null);
  const [busy, setBusy] = useState(false);
  /** `show`: brings the list, and with it the message, onto the screen. */
  const [message, setMessage] = useState<{ text: string; failed: boolean; show: boolean } | null>(null);
  const listTitle = useRef<HTMLHeadingElement>(null);
  const formTitle = useRef<HTMLElement>(null);
  const preview = useSyncExternalStore(subscribePreview, previewed, nothingPreviewed);
  const editing = useSyncExternalStore(subscribeDraft, keptDraft, noDraft)?.holiday ?? null;

  // Browsers without Uzbek month names print "M12"; a numeric date is readable everywhere.
  const language = locale === "uz" ? "en-GB" : localeTags[locale];
  const day = new Intl.DateTimeFormat(language, { dateStyle: locale === "uz" ? "short" : "long", timeZone: "UTC" });
  const { moment } = tashkentDates(locale);

  // Only once the message is on the page: a line that appears while the browser scrolls can stop it on the way.
  useEffect(() => { if (message?.show) listTitle.current?.focus(); }, [message]);

  async function change(request: HolidayRequest) {
    const pressed = document.activeElement;
    setBusy(true);
    setMessage(null);
    const answer = await changeHolidays(request);
    setBusy(false);
    // The message stands at the top of the list, which on a phone is far above the form. A failure always has to be seen; a
    // success does not take the keyboard from somebody who is typing, and a switch shows its own answer.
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
      if ((request.action === "save" || request.action === "dates") && draft?.holiday?.id === request.id) {
        openForm(null);
        // Whatever had the keyboard in that form is gone with it.
        movedOn = false;
      }
      // Otherwise the next "Save" would undo this switch.
      if (request.action === "switch" && draft?.holiday?.id === request.id) {
        keepDraft({ ...draft, fields: { ...draft.fields, on: request.on } });
      }
      setMessage({ text: request.action === "remove" ? copy.removed : copy.saved, failed: false, show: request.action !== "switch" && !movedOn });
    } else if (!answer.problems) {
      const texts: Partial<Record<string, string>> = copy.errors;
      setMessage({ text: texts[answer.error ?? "other"] ?? copy.errors.other, failed: true, show: true });
    }
    return answer;
  }

  /** The form filled with a holiday, or empty and folded again. The key makes React start it afresh. */
  function openForm(holiday: Holiday | null) {
    keepDraft(holiday && { holiday, fields: holiday });
    setFormOpen(holiday !== null);
    setFormKey(key => key + 1);
  }

  async function remove(holiday: Holiday) {
    const answer = await change({ action: "remove", id: holiday.id });
    setRemoving(null);
    if (answer.holidays && keptDraft()?.holiday?.id === holiday.id) openForm(null);
  }

  return (
    <div className="content-gutter account-page">
      <AdminBand back={{ href: "/account", text: copy.back }} title={copy.holidays} intro={copy.intro} section="holidays" />

      <div className="admin-sheets">
        <section className="account-panel admin-list" aria-labelledby="admin-holidays">
          <h2 id="admin-holidays" ref={listTitle} tabIndex={-1} className="sr-only">{copy.holidays}</h2>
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
                      {/* The server and the browser may put different spaces around the dash. */}
                      <p suppressHydrationWarning>{day.formatRange(Date.parse(holiday.from), Date.parse(holiday.to))}</p>
                      {status === "planned" ? null : <p className="admin-status">{copy.status[status]}</p>}
                    </div>
                    <label className="admin-switch">
                      <span className="sr-only">{copy.showFor(name)}</span>
                      {/* Not disabled while busy: that would take the keyboard's place on the page away. */}
                      <input type="checkbox" role="switch" checked={holiday.on}
                        onChange={event => { if (!busy) void change({ action: "switch", id: holiday.id, on: event.target.checked }); }} />
                    </label>
                  </div>
                  {holiday.on && holiday.auto === "expected" ? <p>{copy.expected}</p> : holiday.auto === "changed" ? <p>{copy.changed}</p> : null}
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
                        aria-label={`${preview === holiday.decoration ? copy.stop : copy.preview}: ${name}`} title={decorationNames[locale][holiday.decoration]}
                        onClick={() => previewOnPage(preview === holiday.decoration ? null : holiday.decoration)}>
                        {preview === holiday.decoration ? copy.stop : copy.preview}
                      </button>
                      <button type="button" className="account-action focus-ring" aria-label={`${holiday.auto ? copy.changeDates : copy.change}: ${name}`}
                        onClick={() => { openForm(holiday); formTitle.current?.focus(); }}>{holiday.auto ? copy.changeDates : copy.change}</button>
                      {/* One of the calendar comes back every year, so it can only be switched off. */}
                      {holiday.auto ? null : <button type="button" data-remove className="account-action focus-ring" aria-label={`${copy.remove}: ${name}`}
                        onClick={() => setRemoving(holiday.id)}>{copy.remove}</button>}
                    </div>
                  )}
                </li>
              );
            })}</ul>
          ) : <p>{copy.none}</p>}
        </section>

        <div className="admin-aside">
        <details className="account-panel admin-fold admin-editor" open={formOpen} onToggle={event => setFormOpen(event.currentTarget.open)}>
          <summary ref={formTitle} className="focus-ring"><h2>{!editing ? copy.add : editing.auto ? `${copy.changeDates}: ${editing.names[locale]}` : copy.changeTitle}</h2></summary>
          <HolidayForm key={formKey} holiday={editing} busy={busy} onSave={change} onPreview={previewOnPage}
            onCancel={() => { openForm(null); formTitle.current?.focus(); }} />
        </details>

        {log.length ? (
          <details className="account-panel admin-fold admin-log">
            <summary className="focus-ring"><h2>{copy.log}</h2></summary>
            <ol>{log.map(entry => (
              <li key={`${entry.at}-${entry.action}`}>
                <time dateTime={new Date(entry.at).toISOString()}>{moment(entry.at)}</time>
                <span>{copy.actions[entry.action]}{entry.names ? `: ${entry.names[locale]}` : null}{entry.account ? <>: <a className="focus-ring" href={`/admin/accounts/${entry.account}`}>{copy.account}</a></> : null}</span>
              </li>
            ))}</ol>
          </details>
        ) : null}
        </div>
      </div>
    </div>
  );
}
