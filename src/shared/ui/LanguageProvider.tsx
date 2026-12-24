"use client";

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_LOCALE,
  getTranslations,
  localeTags,
  type AppLocale,
} from "../i18n/i18n.ts";
import { LOCALE_KEY, savedLocale } from "../client/saved-locale.ts";

interface LanguageContextValue {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  copy: ReturnType<typeof getTranslations>;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [locale, updateLocale] = useState<AppLocale>(DEFAULT_LOCALE);

  useEffect(() => {
    const saved = savedLocale();
    if (saved !== DEFAULT_LOCALE) startTransition(() => updateLocale(saved));
  }, []);

  useEffect(() => {
    document.documentElement.lang = localeTags[locale];
    document.documentElement.dataset.locale = locale;
  }, [locale]);

  const setLocale = useCallback((nextLocale: AppLocale) => {
    updateLocale(nextLocale);
    try { window.localStorage.setItem(LOCALE_KEY, nextLocale); } catch { /* Session-only preference. */ }
  }, []);

  const value = useMemo(
    () => ({ locale, setLocale, copy: getTranslations(locale) }),
    [locale, setLocale],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used inside LanguageProvider");
  return context;
}
