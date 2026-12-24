import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { recordWords } from "../copy/activity-copy.ts";
import type { Action, Visit } from "../domain/activity.ts";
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

const Time = ({ at, format }: { at: number; format: (at: number) => string }) => <time dateTime={new Date(at).toISOString()}>{format(at)}</time>;

export function VisitList({ visits, locale, format }: { visits: Visit[]; locale: AppLocale; format: (at: number) => string }) {
  return (
    <ol className="record-list">{visits.map(visit => (
      <li key={visit.at}>
        <Time at={visit.at} format={format} />
        <div>
          <p className="record-main">{placeName(visit.place, locale)}</p>
          <p>{deviceName(visit.device, locale)}. {recordWords[locale].pages[visit.page]}, {visit.locale.toUpperCase()}</p>
        </div>
      </li>
    ))}</ol>
  );
}

export function ActionList({ actions, locale, format }: { actions: Action[]; locale: AppLocale; format: (at: number) => string }) {
  return (
    <ol className="record-list">{actions.map((action, index) => (
      <li key={`${action.at}-${index}`}>
        <Time at={action.at} format={format} />
        <div>
          <p className="record-main">{recordWords[locale].actions[action.kind]}</p>
          {action.place && action.device ? <p>{placeName(action.place, locale)}. {deviceName(action.device, locale)}</p> : null}
        </div>
      </li>
    ))}</ol>
  );
}
