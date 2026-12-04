"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { usePreferences } from "./PreferencesProvider";
import { useLanguage } from "./LanguageProvider";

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
 */
export function ThemeToggle({ variant = "icon", onToggle }: { variant?: "icon" | "row"; onToggle?: () => void }) {
  const { locale } = useLanguage();
  const { preferences, ready, setPreference } = usePreferences();
  const systemDark = useSyncExternalStore(subscribe, systemIsDark, serverIsDark);
  const dark = preferences.theme === "dark" || (preferences.theme === "system" && systemDark);
  const label = dark ? labels[locale].light : labels[locale].dark;
  const icon = dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />;
  function toggle() {
    setPreference("theme", dark ? "light" : "dark");
    onToggle?.();
  }
  if (variant === "row") {
    return (
      <button type="button" disabled={!ready} data-theme-toggle onClick={toggle}
        className="focus-ring flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-ink hover:bg-sunken disabled:opacity-60">
        {icon}{label}
      </button>
    );
  }
  return (
    <button type="button" disabled={!ready} data-theme-toggle aria-label={label} title={label} onClick={toggle}
      className="focus-ring inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] border border-line bg-surface text-ink transition-colors hover:bg-sunken disabled:opacity-60">
      {icon}
    </button>
  );
}
