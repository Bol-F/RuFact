import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { recordWords } from "../copy/activity-copy.ts";
import type { Device } from "../domain/device.ts";
import type { Place } from "../domain/place.ts";

export function deviceName({ kind, browser, system, model }: Device, locale: AppLocale) {
  return [model ?? recordWords[locale].kinds[kind], system, browser].filter(Boolean).join(", ");
}

export function placeName({ city, country, ip }: Place, locale: AppLocale) {
  // Browsers do not know the names of countries in Uzbek; the one that most visitors come from is written here.
  const land = country && (locale === "uz" && country === "UZ" ? "O‘zbekiston" : new Intl.DisplayNames([locale === "uz" ? "en" : locale], { type: "region" }).of(country));
  return [[city, land].filter(Boolean).join(", ") || recordWords[locale].unknownPlace, ip && `IP ${ip}`].filter(Boolean).join(", ");
}
