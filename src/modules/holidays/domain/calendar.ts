import { addDays, isDay, type Decoration, type Holiday, type HolidayNames, type HolidayProblems } from "./holiday.ts";

/** A holiday that comes by itself every year. The database holds only what the admin changed about it. */
export interface CalendarHoliday {
  id: `auto-${string}`;
  names: HolidayNames;
  decoration: Decoration;
  /** The day itself: the same one every year ("03-21"), or one for each year. */
  day: string | Readonly<Record<number, string>>;
  /** Days with the decoration before and after that day. */
  before?: number;
  after?: number;
  /** The moon decides, and the country names the day shortly before. The date can be off by a day until then. */
  announced?: true;
}

/** The admin's own dates count for the holiday of one year only. */
export interface CalendarChange { on: boolean; dates?: { year: number; from: string; to: string } }
export interface CalendarDates { year: number; from: string; to: string }

/** The dates the admin gives may be this far from the ones in the calendar. More is a mistyped month or year. */
export const MAX_MOVE_DAYS = 45;

export const isCalendarId = (id: unknown): id is CalendarHoliday["id"] => typeof id === "string" && id.startsWith("auto-");

/** The dates in the calendar for one year, or null when nobody knows them yet. */
function datesIn({ day, before = 0, after = 0 }: CalendarHoliday, year: number): CalendarDates | null {
  const itself = typeof day === "string" ? `${year}-${day}` : day[year];
  return itself ? { year, from: addDays(itself, -before), to: addDays(itself, after) } : null;
}

/** The dates of the holiday that is running on a day or comes next, and those the calendar gives for the same year. */
export function calendarDates(holiday: CalendarHoliday, change: CalendarChange | null, today: string): { dates: CalendarDates; usual: CalendarDates } | null {
  const now = Number(today.slice(0, 4));
  // New Year begins in the year before, and a changed date may lie across the turn of the year.
  for (const year of [now - 1, now, now + 1, now + 2]) {
    const usual = datesIn(holiday, year);
    if (!usual) continue;
    const dates = change?.dates?.year === year ? change.dates : usual;
    if (dates.to >= today) return { dates, usual };
  }
  return null;
}

/** A calendar holiday as the panel and the schedule see it: like any other, with its next dates. */
export function calendarHoliday(holiday: CalendarHoliday, change: CalendarChange | null, today: string): Holiday | null {
  const found = calendarDates(holiday, change, today);
  if (!found) return null;
  const { dates: { from, to }, usual } = found;
  const changed = from !== usual.from || to !== usual.to;
  return {
    id: holiday.id, names: holiday.names, decoration: holiday.decoration, from, to, on: change?.on ?? true,
    auto: changed ? "changed" : holiday.announced ? "expected" : "usual",
  };
}

/** A stored change, or null. Values from the database are never trusted to have the right shape. */
export function parseCalendarChange(value: unknown): CalendarChange | null {
  if (!value || typeof value !== "object") return null;
  const { on, dates } = value as { on?: unknown; dates?: unknown };
  if (typeof on !== "boolean") return null;
  const { year, from, to } = (dates && typeof dates === "object" ? dates : {}) as Record<string, unknown>;
  return typeof year === "number" && Number.isSafeInteger(year) && isDay(from) && isDay(to) && from <= to ? { on, dates: { year, from, to } } : { on };
}

/** Checks the dates that the admin gives for the next time a calendar holiday comes. */
export function readCalendarDates(input: unknown, usual: CalendarDates): { dates: CalendarDates } | { problems: HolidayProblems } {
  const { from, to } = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const problems: HolidayProblems = {};
  if (!isDay(from)) problems.from = "date";
  else if (from < addDays(usual.from, -MAX_MOVE_DAYS) || from > addDays(usual.from, MAX_MOVE_DAYS)) problems.from = "far";
  if (!isDay(to)) problems.to = "date";
  else if (isDay(from) && to < from) problems.to = "order";
  else if (isDay(from) && to > addDays(from, MAX_MOVE_DAYS)) problems.to = "far";
  return Object.keys(problems).length || !isDay(from) || !isDay(to) ? { problems } : { dates: { year: usual.year, from, to } };
}
