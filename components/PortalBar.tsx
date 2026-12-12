"use client";

import { CircleHelp, Clock3, Eye } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { localeTags, type AppLocale } from "@/lib/i18n";
import { TEXT_SIZES } from "@/lib/preferences";
import { profileCopy } from "@/lib/profile-copy";
import { useLanguage } from "./LanguageProvider";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { usePreferences } from "./PreferencesProvider";

const zone = "Asia/Tashkent";
const time = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" });

// Some browsers only provide placeholder month names for Uzbek Latin.
const uzbekMonths = [
  "yanvar", "fevral", "mart", "aprel", "may", "iyun",
  "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr",
];

function portalDate(date: Date, locale: AppLocale) {
  if (locale === "uz") {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone }).formatToParts(date);
    const value = (type: string) => Number(parts.find(part => part.type === type)?.value);
    return `${value("day")}-${uzbekMonths[value("month") - 1]} ${value("year")}-yil`;
  }
  return date.toLocaleDateString(localeTags[locale], {
    timeZone: zone, day: "numeric", month: "long", year: "numeric",
  });
}

function TashkentTime() {
  const { locale } = useLanguage();
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let timer: number;
    function tick() {
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(tick, 60000 - date.getTime() % 60000);
    }
    tick();
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="portal-time">
      <Clock3 size={15} aria-hidden="true" />
      <span>{{ uz: "Toshkent", ru: "Ташкент", en: "Tashkent" }[locale]}</span>
      <time dateTime={now?.toISOString()}>{now ? time.format(now) : ""}</time>
      <span className="portal-date">
        {now && portalDate(now, locale)}
      </span>
    </div>
  );
}

export function PortalBar() {
  const { locale, copy } = useLanguage();
  const { preferences, ready, setPreference } = usePreferences();
  const labels = profileCopy[locale];

  return (
    <div className="portal-bar">
      <TashkentTime />
      <Link href="/#questions" prefetch={false} className="portal-help focus-ring">
        <CircleHelp size={15} aria-hidden="true" />
        {copy.navigation.faq}
      </Link>
      <div className="portal-reading" role="group" aria-label={labels.size}>
        <Eye size={17} aria-hidden="true" />
        {TEXT_SIZES.map(size => (
          <button
            key={size}
            type="button"
            className="focus-ring"
            disabled={!ready}
            title={labels.sizes[size]}
            aria-label={labels.sizes[size]}
            aria-pressed={preferences.textSize === size}
            onClick={() => setPreference("textSize", size)}
          >
            A
          </button>
        ))}
      </div>
      <LanguageSwitcher />
    </div>
  );
}
