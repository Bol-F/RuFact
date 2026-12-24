"use client";

import Link from "next/link";
import { ArrowLeft, ArrowUpRight, ChevronDown, History, Monitor, Moon, RotateCcw, ShieldCheck, SlidersHorizontal, Sun, Trash2, X } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AccountLink } from "#src/modules/account/ui/AccountLink.tsx";
import { useAnalysisHistory } from "#src/modules/verification/client/useAnalysisHistory.ts";
import { ANALYSIS_HISTORY_MAX_ITEMS, type AnalysisHistoryEntry } from "#src/modules/verification/client/analysis-history.ts";
import { localeTags } from "#src/shared/i18n/i18n.ts";
import { MASCOT_DEFAULTS, writeMascot } from "#src/modules/mascot/client/mascot.ts";
import { profileCopy } from "../copy/profile-copy.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { LanguageSwitcher } from "#src/shared/ui/LanguageSwitcher.tsx";
import { setDecorationsWanted } from "#src/modules/holidays/client/holiday-switch.ts";
import { HolidaySwitch } from "#src/modules/holidays/ui/HolidaySwitch.tsx";
import { MascotSettings } from "#src/modules/mascot/ui/MascotSettings.tsx";
import { usePreferences } from "#src/shared/ui/PreferencesProvider.tsx";

import "./profile.css";

const fontChoices = ["original", "sans", "serif"] as const;
const sizeChoices = ["normal", "large", "larger"] as const;
const themeChoices = ["system", "light", "dark"] as const;
const themeIcons = { system: Monitor, light: Sun, dark: Moon } as const;
const topicChoices = ["general", "news", "sport", "health", "science", "politics"] as const;
const fontStyles: Record<(typeof fontChoices)[number], CSSProperties> = {
  original: { fontFamily: "var(--font-onest), system-ui, sans-serif" },
  sans: { fontFamily: "system-ui, sans-serif" },
  serif: { fontFamily: "var(--font-literata), Georgia, serif" },
};

function Choice<T extends string>({ name, title, values, current, change, render }: {
  name: string;
  title: string;
  values: readonly T[];
  current: T;
  change: (value: T) => void;
  render: (value: T, index: number) => ReactNode;
}) {
  const { ready } = usePreferences();
  return (
    <fieldset disabled={!ready} data-testid={`profile-${name}`} className="setting-row">
      <legend>{title}</legend>
      <div className="setting-options">
        {values.map((value, index) => (
          <label key={value}>
            <input type="radio" name={`profile-${name}`} value={value}
              checked={current === value} onChange={() => change(value)} className="sr-only" />
            <span>{render(value, index)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function HistoryRestoreControl({ item, label, disabled, disabledReason, onRestore }: { item: AnalysisHistoryEntry; label: string; disabled: boolean; disabledReason: string; onRestore?: (item: AnalysisHistoryEntry) => void }) {
  const className = "focus-ring inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-brand disabled:cursor-wait disabled:opacity-50";
  const content = <>{label}<ArrowUpRight size={14} aria-hidden="true" /></>;
  if (disabled) return <button type="button" disabled title={disabledReason} className={className}>{content}</button>;
  if (onRestore) return <button type="button" onClick={() => onRestore(item)} className={className}>{content}</button>;
  return <Link href={`/?history=${encodeURIComponent(item.id)}#analyzer`} className={className}>{content}</Link>;
}

interface HistoryProps {
  onRestore?: (item: AnalysisHistoryEntry) => void;
  restoreDisabled?: boolean;
}

function focusCancel(node: HTMLButtonElement | null) {
  node?.focus();
}

function HistorySettings({ onRestore, restoreDisabled = false }: HistoryProps) {
  const { locale } = useLanguage();
  const copy = profileCopy[locale];
  const history = useAnalysisHistory();
  const [confirmation, setConfirmation] = useState<"clear" | "disable" | null>(null);
  const [notice, setNotice] = useState("");
  const toggle = useRef<HTMLInputElement>(null);
  const clear = useRef<HTMLButtonElement>(null);
  const dates = new Intl.DateTimeFormat(localeTags[locale], {
    dateStyle: "short", timeStyle: "short",
  });

  function finish(confirmed: boolean) {
    if (confirmed) {
      if (confirmation === "disable") history.disable();
      else history.clear();
      setNotice(confirmation === "disable" ? copy.stopped : copy.cleared);
    }
    const target = confirmation === "clear" && !confirmed ? clear : toggle;
    setConfirmation(null);
    target.current?.focus();
  }

  return (
    <section id="profile-history" className="settings-section" tabIndex={-1} aria-labelledby="history-title">
      <h2 id="history-title"><History size={18} aria-hidden="true" />{copy.history}</h2>
      <label className="profile-toggle">
        {copy.historyEnable}
        <input type="checkbox" ref={toggle} data-testid="profile-history-enabled" checked={history.enabled}
          disabled={!history.isHydrated}
          onChange={() => {
            setNotice("");
            if (history.enabled) setConfirmation("disable");
            else history.enable();
          }} />
      </label>
      <p>{history.enabled ? copy.historyText : copy.disabledText}</p>
      {history.error && <p role="alert" className="history-error">{copy.error}</p>}
      <span className="sr-only" role="status">{notice}</span>
      {confirmation && (
        <div data-testid="profile-history-confirmation" className="history-confirm" role="alert">
          <strong>{confirmation === "disable" ? copy.confirmDisable : copy.confirmClear}</strong>
          <p>{copy.confirmDetail}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="profile-history-cancel" ref={focusCancel}
              onClick={() => finish(false)} className="focus-ring">{copy.cancel}</button>
            <button type="button" data-testid="profile-history-confirm"
              onClick={() => finish(true)} className="focus-ring">{copy.confirm}</button>
          </div>
        </div>
      )}
      {history.items.length ? (
        <>
          <div className="history-tally">
            <span>{history.items.length} / {ANALYSIS_HISTORY_MAX_ITEMS} {copy.historyCount}</span>
            <button ref={clear} type="button" data-testid="profile-history-clear" onClick={() => setConfirmation("clear")}
              className="focus-ring">{copy.clear}</button>
          </div>
          {restoreDisabled && <p role="status">{copy.restorePending}</p>}
          <ol data-testid="profile-history-list">
            {history.items.map(item => (
              <li key={item.id} data-testid="profile-history-item">
                <time dateTime={item.analyzedAt}>{dates.format(new Date(item.analyzedAt))}</time>
                <p className="line-clamp-3">{item.text}</p>
                <div className="flex items-center justify-between">
                  <HistoryRestoreControl item={item} label={copy.restore} disabled={restoreDisabled}
                    disabledReason={copy.restorePending} onRestore={onRestore} />
                  <button type="button" onClick={() => { history.remove(item.id); setNotice(copy.deleted); }}
                    aria-label={`${copy.delete}: ${item.text.slice(0, 70)}`} title={copy.delete}
                    className="focus-ring grid size-11 place-items-center rounded-lg text-muted hover:text-contradicted">
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : history.enabled && <p className="history-empty">{copy.empty}</p>}
    </section>
  );
}

export function ProfileSettings({ onClose, ...historyProps }: HistoryProps & { onClose?: () => void }) {
  const { locale } = useLanguage();
  const { preferences, setPreference, resetPreferences, persistent, ready } = usePreferences();
  const copy = profileCopy[locale];
  const [reset, setReset] = useState(false);
  const saved = ready ? persistent ? copy.saved : copy.sessionOnly : copy.loading;

  const more = { uz: "Qo‘shimcha sozlamalar", en: "More options", ru: "Дополнительные настройки" }[locale];
  const moreNote = { uz: "Shrift, matn o‘lchami, qidiruv yo‘nalishi, panda", en: "Font, text size, search topic, panda", ru: "Шрифт, размер текста, тема поиска, панда" }[locale];

  return (
    <div className="profile-settings" data-testid="profile-settings">
      {!onClose && (
        <div className="page-band page-band--overlap">
          <Link href="/#analyzer" className="profile-back focus-ring">
            <ArrowLeft size={16} aria-hidden="true" />{copy.back}
          </Link>
        </div>
      )}
      <div className="settings-frame">
        <div className="settings-head">
          <div className="settings-title">
            <h1 id="profile-heading">{copy.title}</h1>
            {onClose && (
              <button type="button" onClick={onClose} aria-label={copy.close} className="focus-ring">
                <X size={21} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <div className="settings-body">
          <AccountLink />
          <div id="profile-general" onChange={() => setReset(false)}>
            <p role="status" className={reset || (ready && !persistent) ? "settings-saved" : "sr-only"}>
              <ShieldCheck size={17} aria-hidden="true" />
              {reset ? copy.resetDone : saved}
            </p>
            <div className="setting-row setting-inline" data-testid="profile-language">
              <span>{copy.language}</span>
              <LanguageSwitcher />
            </div>
            <Choice name="theme" title={copy.theme} values={themeChoices} current={preferences.theme}
              change={value => setPreference("theme", value)} render={value => {
                const Icon = themeIcons[value];
                return <span title={copy.themeNotes[value]}><Icon size={16} aria-hidden="true" />{copy.themes[value]}</span>;
              }} />
            <HolidaySwitch />
          </div>
          <HistorySettings {...historyProps} />
          <details className="settings-more" data-testid="profile-more">
            <summary className="focus-ring">
              <span><SlidersHorizontal size={18} aria-hidden="true" />{more}<small>{moreNote}</small></span>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <div onChange={() => setReset(false)}>
            <Choice name="font" title={copy.font} values={fontChoices} current={preferences.font}
              change={value => setPreference("font", value)}
              render={value => <span title={copy.fontNotes[value]} style={fontStyles[value]}>{copy.fonts[value]}</span>} />
            <Choice name="text-size" title={copy.size} values={sizeChoices} current={preferences.textSize}
              change={value => setPreference("textSize", value)}
              render={(value, index) => <span><b style={{ fontSize: 13 + index * 3 }} aria-hidden="true">A</b>{copy.sizes[value]}</span>} />
            <p className="settings-preview" key={`${preferences.font}-${preferences.textSize}`}>{copy.preview}</p>
            <div className="setting-row" data-testid="profile-topic">
              <label className="setting-inline">
                {copy.topic}
                <span className="topic-select">
                  <select className="focus-ring" name="profile-topic" disabled={!ready} value={preferences.topic}
                    onChange={event => setPreference("topic", event.target.value as typeof preferences.topic)}>
                    {topicChoices.map(value => <option key={value} value={value}>{copy.topics[value]}</option>)}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </span>
              </label>
              <p>{copy.topicCaution}</p>
            </div>
            </div>
            <MascotSettings />
            <div className="settings-reset">
              <button type="button" disabled={!ready} onClick={() => { resetPreferences(); writeMascot(MASCOT_DEFAULTS); setDecorationsWanted(true); setReset(true); }}
                className="focus-ring">
                <RotateCcw size={16} aria-hidden="true" />{copy.reset}
              </button>
              <p>{copy.resetText}</p>
            </div>
          </details>
          <a href="https://t.me/RuFact_bot" target="_blank" rel="noopener noreferrer"
            className="profile-telegram focus-ring" title={copy.telegramOpen}>
            {copy.telegram}
            <span>@RuFact_bot <ArrowUpRight size={16} aria-hidden="true" /></span>
          </a>
        </div>
      </div>
    </div>
  );
}
