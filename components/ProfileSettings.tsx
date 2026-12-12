"use client";

import Link from "next/link";
import { ArrowLeft, ArrowUpRight, BookOpen, Check, History, Languages, Monitor, Moon, Palette, RotateCcw, Search, Send, ShieldCheck, Sun, Trash2, X } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { useAnalysisHistory } from "@/hooks/useAnalysisHistory";
import { ANALYSIS_HISTORY_MAX_ITEMS, type AnalysisHistoryEntry } from "@/lib/analysis-history";
import { localeTags } from "@/lib/i18n";
import { profileCopy } from "@/lib/profile-copy";
import { useLanguage } from "./LanguageProvider";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { usePreferences } from "./PreferencesProvider";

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

function SettingSection({ title, description, icon, children, id }: { title: string; description: string; icon: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="flex min-w-0 flex-col gap-5 rounded-[20px] border border-line bg-surface p-4 shadow-[var(--shadow)] sm:p-6 lg:first:row-span-2 lg:[&:nth-child(4)]:col-span-2">
      <div>
        <h2 className="flex items-center gap-3 text-lg font-bold tracking-tight">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">{icon}</span>
          {title}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-muted">{description}</p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

interface PreferenceChoiceProps {
  name: string;
  value: string;
  selected: boolean;
  onSelect: () => void;
  title: string;
  note?: string;
  icon?: ReactNode;
  titleStyle?: CSSProperties;
}

function PreferenceChoice({ name, value, selected, onSelect, title, note, icon, titleStyle }: PreferenceChoiceProps) {
  return (
    <label className="relative min-w-0 cursor-pointer">
      <input type="radio" name={`profile-${name}`} value={value} checked={selected} onChange={onSelect} className="peer sr-only" />
      <span className={`flex h-full min-h-12 flex-col justify-center gap-1 rounded-xl border px-3 py-2.5 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand peer-disabled:cursor-wait ${selected ? "border-brand bg-brand-soft text-ink" : "border-line bg-surface hover:border-brand"}`}>
        <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold" style={titleStyle}>
          {icon}{title}
          {selected && <Check className="ml-auto shrink-0 text-brand" size={16} aria-hidden="true" />}
        </span>
        {note && <span className={`text-xs leading-relaxed ${selected ? "text-ink" : "text-muted"}`}>{note}</span>}
      </span>
    </label>
  );
}

function HistoryRestoreControl({ item, label, disabled, disabledReason, onRestore }: { item: AnalysisHistoryEntry; label: string; disabled: boolean; disabledReason: string; onRestore?: (item: AnalysisHistoryEntry) => void }) {
  const className = "focus-ring inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-xs font-bold text-ink disabled:cursor-wait disabled:opacity-50";
  const content = <>{label}<ArrowUpRight size={14} aria-hidden="true" /></>;
  if (disabled) return <button type="button" disabled title={disabledReason} className={className}>{content}</button>;
  if (onRestore) return <button type="button" onClick={() => onRestore(item)} className={className}>{content}</button>;
  return <Link href={`/?history=${encodeURIComponent(item.id)}#analyzer`} className={className}>{content}</Link>;
}

export function ProfileSettings({ onClose, onRestore, restoreDisabled = false }: { onClose?: () => void; onRestore?: (item: AnalysisHistoryEntry) => void; restoreDisabled?: boolean }) {
  const { locale } = useLanguage();
  const { preferences, setPreference, resetPreferences, persistent, ready } = usePreferences();
  const copy = profileCopy[locale];
  const history = useAnalysisHistory();
  const [confirmation, setConfirmation] = useState<"clear" | "disable" | null>(null);
  const [announcement, setAnnouncement] = useState("");

  function confirmHistoryChange() {
    if (confirmation === "disable") history.disable();
    else history.clear();
    setConfirmation(null);
  }

  return (
    <div className="content-gutter wrap-anywhere" data-testid="profile-settings">
      <div className="mx-auto max-w-6xl pb-12">
        {onClose ? (
          <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-page py-2">
            <span className="flex items-center gap-2 text-xs font-medium text-muted">
              <ShieldCheck size={16} className="shrink-0 text-brand" aria-hidden="true" />{copy.local}
            </span>
            <button type="button" onClick={onClose} aria-label={copy.close} className="focus-ring flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-surface hover:border-brand hover:text-brand">
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <Link href="/#analyzer" className="focus-ring mt-4 inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-muted hover:text-brand">
            <ArrowLeft size={16} aria-hidden="true" />{copy.back}
          </Link>
        )}
        <div className="py-6 sm:py-7">
          {!onClose && <p className="mb-2 text-sm font-semibold text-brand">{copy.eyebrow}</p>}
          <h1 id="profile-heading" className="text-3xl leading-tight font-bold tracking-[-0.04em] sm:text-4xl">{copy.title}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">{copy.intro}</p>
          <p role="status" className={`mt-4 flex w-fit items-start gap-2 text-sm leading-relaxed ${persistent ? "text-muted" : "text-mixed"}`}>
            <ShieldCheck size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            {!onClose && `${copy.local} · `}{!ready ? copy.loading : persistent ? copy.saved : copy.sessionOnly}
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <SettingSection title={copy.interface} description={copy.interfaceText} icon={<BookOpen size={20} />}>
            <fieldset disabled={!ready} data-testid="profile-language">
              <legend className="mb-2 flex items-center gap-2 text-sm font-bold"><Languages size={15} aria-hidden="true" />{copy.language}</legend>
              <LanguageSwitcher compact />
            </fieldset>
            <fieldset disabled={!ready} className="mt-5" data-testid="profile-font">
              <legend className="mb-2 text-sm font-bold">{copy.font}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {fontChoices.map(value => (
                  <PreferenceChoice key={value} name="font" value={value} selected={preferences.font === value}
                    onSelect={() => setPreference("font", value)} title={copy.fonts[value]} titleStyle={fontStyles[value]} note={copy.fontNotes[value]} />
                ))}
              </div>
            </fieldset>
            <fieldset disabled={!ready} className="mt-5" data-testid="profile-text-size">
              <legend className="mb-2 text-sm font-bold">{copy.size}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {sizeChoices.map((value, index) => (
                  <PreferenceChoice key={value} name="text-size" value={value} selected={preferences.textSize === value}
                    onSelect={() => setPreference("textSize", value)} title={copy.sizes[value]}
                    icon={<span aria-hidden="true" className="font-bold" style={{ fontSize: `${14 + index * 3}px` }}>A</span>} />
                ))}
              </div>
            </fieldset>
            <p className="mt-5 rounded-xl bg-sunken p-4 text-sm leading-relaxed text-ink">{copy.preview}</p>
          </SettingSection>

          <SettingSection title={copy.theme} description={copy.themeText} icon={<Palette size={20} />}>
            <fieldset disabled={!ready} data-testid="profile-theme">
              <legend className="sr-only">{copy.theme}</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {themeChoices.map(value => {
                  const Icon = themeIcons[value];
                  return (
                    <PreferenceChoice key={value} name="theme" value={value} selected={preferences.theme === value}
                      onSelect={() => setPreference("theme", value)} title={copy.themes[value]} note={copy.themeNotes[value]}
                      icon={<Icon size={16} className="shrink-0" aria-hidden="true" />} />
                  );
                })}
              </div>
            </fieldset>
          </SettingSection>
          <SettingSection title={copy.topic} description={copy.topicText} icon={<Search size={20} />}>
            <fieldset disabled={!ready} data-testid="profile-topic">
              <legend className="sr-only">{copy.topic}</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {topicChoices.map(value => (
                  <PreferenceChoice key={value} name="topic" value={value} selected={preferences.topic === value}
                    onSelect={() => setPreference("topic", value)} title={copy.topics[value]} />
                ))}
              </div>
            </fieldset>
            <p className="mt-3 text-xs leading-relaxed text-muted">{copy.topicCaution}</p>
          </SettingSection>

          <SettingSection id="profile-history" title={copy.history} description={copy.historyText} icon={<History size={20} />}>
            <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4 rounded-xl border border-line bg-sunken p-3"><span><span className="block text-sm font-bold">{copy.historyEnable}</span><span className="mt-1 block text-xs text-muted">{history.enabled ? copy.historyOn : copy.historyOff}</span></span><input type="checkbox" data-testid="profile-history-enabled" checked={history.enabled} disabled={!history.isHydrated} onChange={() => { setConfirmation(null); if (history.enabled) setConfirmation("disable"); else history.enable(); }} className="focus-ring h-5 w-5 shrink-0 accent-brand" /></label>
            {history.error ? <p role="alert" className="mt-3 rounded-xl bg-mixed-soft p-3 text-sm leading-relaxed text-mixed">{copy.error}</p> : null}
            {confirmation ? <div data-testid="profile-history-confirmation" role="alert" className="mt-4 rounded-xl border border-contradicted/30 bg-contradicted-soft p-4"><p className="text-sm font-bold text-ink">{confirmation === "disable" ? copy.confirmDisable : copy.confirmClear}</p><p className="mt-1 text-xs leading-relaxed text-ink">{copy.confirmDetail}</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" data-testid="profile-history-confirm" onClick={confirmHistoryChange} className="focus-ring min-h-11 rounded-xl bg-contradicted px-4 text-sm font-bold text-surface">{copy.confirm}</button><button type="button" data-testid="profile-history-cancel" onClick={() => setConfirmation(null)} className="focus-ring min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-bold text-ink hover:bg-sunken">{copy.cancel}</button></div></div> : null}
            {history.items.length ? <><div className="mb-3 mt-5 flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold text-muted">{history.items.length} / {ANALYSIS_HISTORY_MAX_ITEMS} {copy.historyCount}</p><button type="button" data-testid="profile-history-clear" onClick={() => setConfirmation("clear")} className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-xs font-bold text-contradicted"><Trash2 size={14} aria-hidden="true" />{copy.clear}</button></div>{restoreDisabled ? <p role="status" className="mb-3 text-xs leading-relaxed text-muted">{copy.restorePending}</p> : null}<ol data-testid="profile-history-list" className="grid gap-3 sm:grid-cols-2">{history.items.map(item => <li key={item.id} data-testid="profile-history-item" className="flex min-w-0 flex-col rounded-xl border border-line bg-surface p-4"><time dateTime={item.analyzedAt} className="text-xs text-muted">{new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(item.analyzedAt))}</time><p className="mt-2 line-clamp-3 break-words text-sm leading-relaxed text-ink">{item.text}</p><div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2"><HistoryRestoreControl item={item} label={copy.restore} disabled={restoreDisabled} disabledReason={copy.restorePending} onRestore={onRestore} /><button type="button" onClick={() => history.remove(item.id)} aria-label={`${copy.delete}: ${item.text.slice(0, 70)}`} className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-contradicted"><Trash2 size={14} aria-hidden="true" />{copy.delete}</button></div></li>)}</ol></> : <div className="py-7 text-center"><p className="text-sm font-bold text-ink">{copy.empty}</p><p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted">{history.enabled ? copy.emptyText : copy.disabledText}</p></div>}
          </SettingSection>

          <SettingSection title={copy.telegram} description={copy.telegramText} icon={<Send size={20} />}>
            <a href="https://t.me/RuFact_bot" target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-brand-ink hover:opacity-90" aria-label={`${copy.telegramOpen}: @RuFact_bot`}>
              @RuFact_bot<ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </SettingSection>
          <SettingSection title={copy.reset} description={copy.resetText} icon={<RotateCcw size={20} />}>
            <button type="button" disabled={!ready} onClick={() => { resetPreferences(); setAnnouncement(copy.resetDone); }}
              className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink hover:border-brand">
              {copy.reset}
            </button>
          </SettingSection>
        </div>
        <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
      </div>
    </div>
  );
}
