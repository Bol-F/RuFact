"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { usePreferences } from "#src/shared/ui/PreferencesProvider.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const labels = {
  uz: { dark: "Qorong‘i rejimni yoqish", light: "Yorug‘ rejimni yoqish" },
  ru: { dark: "Включить тёмную тему", light: "Включить светлую тему" },
  en: { dark: "Switch to dark theme", light: "Switch to light theme" },
} as const;

const DARK_QUERY = "(prefers-color-scheme: dark)";
function subscribe(onChange: () => void) {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const systemIsDark = () => window.matchMedia(DARK_QUERY).matches;
const serverIsDark = () => false;

/**
 * One clear action: switch to the opposite of what is on screen now. The
 * "same as device" choice lives in profile settings next to light and dark.
 * The icon variant sits in the desktop header; the row variant, with a
 * visible label, sits in the mobile menu where the header has no room.
 *
 * Which label and icon show is decided in CSS from data-theme and the colour
 * scheme media query (globals.css, .theme-when-*), the same signals the
 * pre-paint script sets, so they are right before React hydrates. React state
 * only decides what a press does.
 */
export function ThemeToggle({ variant = "icon" }: { variant?: "icon" | "row" }) {
  const { locale } = useLanguage();
  const { preferences, ready, setPreference } = usePreferences();
  const systemDark = useSyncExternalStore(subscribe, systemIsDark, serverIsDark);
  const dark = preferences.theme === "dark" || (preferences.theme === "system" && systemDark);
  const copy = labels[locale];
  const toggle = () => setPreference("theme", dark ? "light" : "dark");
  const row = variant === "row";
  const label = (text: string) => row ? text : <span className="sr-only">{text}</span>;
  const content = (
    <>
      <span className="theme-when-light items-center gap-3"><Moon size={18} aria-hidden="true" />{label(copy.dark)}</span>
      <span className="theme-when-dark items-center gap-3"><Sun size={18} aria-hidden="true" />{label(copy.light)}</span>
    </>
  );
  if (row) {
    return (
      <button type="button" disabled={!ready} data-theme-toggle onClick={toggle}
        className="focus-ring flex min-h-11 w-full items-center rounded-xl px-3 py-2.5 text-left text-ink hover:bg-sunken disabled:opacity-60">
        {content}
      </button>
    );
  }
  return (
    <button type="button" disabled={!ready} data-theme-toggle onClick={toggle}
      className="focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border border-line bg-surface text-ink transition-colors hover:bg-sunken disabled:opacity-60">
      {content}
    </button>
  );
}
