import { localeTags, type AppLocale } from "#src/shared/i18n/i18n.ts";

/** The panel speaks of Tashkent time everywhere, so the server and any browser print the same. */
export function tashkentDates(locale: AppLocale) {
  // Browsers without Uzbek month names print "M12"; a numeric date is readable everywhere.
  const language = locale === "uz" ? "en-GB" : localeTags[locale], timeZone = "Asia/Tashkent";
  const dateStyle = locale === "uz" ? "short" as const : "medium" as const;
  const day = new Intl.DateTimeFormat(language, { dateStyle, timeZone });
  const moment = new Intl.DateTimeFormat(language, { dateStyle, timeStyle: "short", timeZone });
  return { day: (at: number) => day.format(at), moment: (at: number) => moment.format(at) };
}
