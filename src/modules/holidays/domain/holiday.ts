import type { AppLocale } from "#src/shared/i18n/i18n.ts";

/** Every decoration is drawn by code that ships with the site. The panel only picks one: no files, addresses or scripts. */
export const DECORATIONS = [
  "snow", "ribbons", "dragon", "hearts", "tulips", "blossom", "crescent", "storks", "fireworks", "leaves", "pumpkins", "lamps",
] as const;
export type Decoration = (typeof DECORATIONS)[number];
export const isDecoration = (value: unknown): value is Decoration => DECORATIONS.includes(value as Decoration);

export const HOLIDAY_LOCALES = ["uz", "ru", "en"] as const satisfies readonly AppLocale[];
export type HolidayNames = Record<AppLocale, string>;

/** What a visitor's browser needs. `from` and `to` are whole days in Tashkent, both included, as "2026-12-31". */
export interface PublicHoliday {
  names: HolidayNames;
  decoration: Decoration;
  from: string;
  to: string;
}
export interface HolidayDraft extends PublicHoliday { on: boolean }
export interface Holiday extends HolidayDraft {
  id: string;
  /** Only for a holiday that comes by itself every year: where its dates come from. "expected" may still move by a day. */
  auto?: "usual" | "expected" | "changed";
}

/** The admin's own ones. Those of the calendar come on top. */
export const MAX_HOLIDAYS = 40;
const MAX_PUBLIC = 60;
export const MAX_NAME_LENGTH = 60;
/** Long enough for a whole winter, short enough to catch a mistyped year. */
export const MAX_HOLIDAY_DAYS = 120;
/** The public list looks a little ahead, because a cached copy may be older than a day on a quiet site. */
export const SCHEDULE_AHEAD_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Uzbekistan keeps UTC+5 all year. */
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;

export const tashkentDay = (now: number) => new Date(now + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
export const msUntilNextTashkentDay = (now: number) => DAY_MS - ((now + TASHKENT_OFFSET_MS) % DAY_MS);
export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** A real calendar day of this century: "2027-02-30" is not one. */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/u.test(value)) return false;
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Plain text for one line: no control, line-break or invisible direction characters. */
function cleanName(value: unknown): string {
  return typeof value === "string" ? value.normalize("NFC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/gu, " ").trim() : "";
}

export type HolidayField = "decoration" | AppLocale | "from" | "to";
export type HolidayProblem = "choose" | "empty" | "long" | "date" | "order" | "length" | "far";
export type HolidayProblems = Partial<Record<HolidayField, HolidayProblem>>;

/** Checks what the panel sent. The server runs it on every save; the form runs the same rules to answer at once. */
export function readHoliday(input: unknown): { holiday: HolidayDraft } | { problems: HolidayProblems } {
  const data = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const given = (data.names && typeof data.names === "object" ? data.names : {}) as Record<string, unknown>;
  const problems: HolidayProblems = {};
  const names = { uz: "", ru: "", en: "" };
  for (const locale of HOLIDAY_LOCALES) {
    names[locale] = cleanName(given[locale]);
    if (!names[locale]) problems[locale] = "empty";
    else if (names[locale].length > MAX_NAME_LENGTH) problems[locale] = "long";
  }
  const { decoration, from, to } = data;
  if (!isDecoration(decoration)) problems.decoration = "choose";
  if (!isDay(from)) problems.from = "date";
  if (!isDay(to)) problems.to = "date";
  if (isDay(from) && isDay(to)) {
    if (to < from) problems.to = "order";
    else if (addDays(from, MAX_HOLIDAY_DAYS - 1) < to) problems.to = "length";
  }
  if (Object.keys(problems).length || !isDecoration(decoration) || !isDay(from) || !isDay(to)) return { problems };
  return { holiday: { names, decoration, from, to, on: data.on === true } };
}

export const isHolidayId = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]{8,40}$/u.test(value);

/** A stored holiday, or null when the value is not one. */
export function parseHoliday(id: string, value: unknown): Holiday | null {
  const read = readHoliday(value);
  return isHolidayId(id) && "holiday" in read ? { id, ...read.holiday } : null;
}

/** The public list as a browser received it. Anything unknown is dropped, so a bad answer only means no decoration. */
export function parseSchedule(value: unknown): PublicHoliday[] {
  const list = value && typeof value === "object" ? (value as { holidays?: unknown }).holidays : null;
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_PUBLIC).flatMap(item => {
    const read = readHoliday(item);
    if (!("holiday" in read)) return [];
    const { names, decoration, from, to } = read.holiday;
    return [{ names, decoration, from, to }];
  });
}

/** The holiday shown on a day. When two overlap, the one that starts later wins: a short feast inside a long winter. */
export function holidayOn<T extends PublicHoliday & { on?: boolean }>(holidays: readonly T[], day: string): T | null {
  const running = holidays.filter(holiday => holiday.on !== false && holiday.from <= day && day <= holiday.to);
  return running.reduce<T | null>((best, holiday) =>
    !best || holiday.from > best.from || (holiday.from === best.from && holiday.to < best.to) ? holiday : best, null);
}

export type HolidayStatus = "shown" | "covered" | "planned" | "ended" | "off";

/** For the panel's list. "covered" is switched on and in its dates, but another holiday is shown instead. */
export function holidayStatus(holiday: Holiday, all: readonly Holiday[], day: string): HolidayStatus {
  if (holiday.to < day) return "ended";
  if (!holiday.on) return "off";
  if (holiday.from > day) return "planned";
  return holidayOn(all, day)?.id === holiday.id ? "shown" : "covered";
}

/** What everybody may see: holidays that are switched on, running or starting soon. No drafts, no ids. */
export function publicSchedule(holidays: readonly Holiday[], day: string): PublicHoliday[] {
  const horizon = addDays(day, SCHEDULE_AHEAD_DAYS);
  return holidays.filter(({ on, from, to }) => on && to >= day && from <= horizon)
    .map(({ names, decoration, from, to }) => ({ names, decoration, from, to }));
}
