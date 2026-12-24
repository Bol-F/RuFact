import { DEFAULT_LOCALE, isAppLocale, type AppLocale } from "../../../lib/i18n.ts";

export const LOCALE_KEY = "rufact.locale.v1";

/** The language chosen in this browser. The page itself starts in the default one and changes a moment later. */
export function savedLocale(): AppLocale {
  try {
    const saved = window.localStorage.getItem(LOCALE_KEY);
    return isAppLocale(saved) ? saved : DEFAULT_LOCALE;
  } catch { return DEFAULT_LOCALE; /* Language switching still works when browser storage is disabled. */ }
}
