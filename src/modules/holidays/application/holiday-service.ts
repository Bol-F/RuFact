import {
  calendarDates, calendarHoliday, isCalendarId, parseCalendarChange, readCalendarDates, type CalendarChange, type CalendarHoliday,
} from "../domain/calendar.ts";
import { MAX_HOLIDAYS, parseHoliday, readHoliday, type Holiday, type HolidayDraft, type HolidayProblems } from "../domain/holiday.ts";

export interface HolidayStore {
  /** The admin's own holidays, and what the admin changed about those of the calendar. */
  all(): Promise<Record<string, unknown>>;
  put(id: string, value: HolidayDraft | CalendarChange): Promise<void>;
  /** False when there was nothing to remove. */
  remove(id: string): Promise<boolean>;
}

/** One holiday after a change, and the whole list as it now is. */
export interface HolidayChange { holiday: Holiday; holidays: Holiday[] }
export type HolidaySave =
  | { status: "saved"; created: boolean } & HolidayChange
  | { status: "invalid"; problems: HolidayProblems }
  | { status: "full" }
  | { status: "missing" };
export type HolidayService = ReturnType<typeof createHolidayService>;

const byDate = (a: Holiday, b: Holiday) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.id.localeCompare(b.id);
const withChanged = (known: Holiday[], holiday: Holiday) => [...known.filter(item => item.id !== holiday.id), holiday].sort(byDate);

export interface HolidayServiceDependencies {
  store: HolidayStore;
  newId: () => string;
  /** The holidays that come by themselves. */
  calendar?: readonly CalendarHoliday[];
  /** The day in Tashkent, as "2027-03-21". */
  today?: () => string;
}

export function createHolidayService({ store, newId, calendar = [], today = () => "" }: HolidayServiceDependencies) {
  async function read() {
    const stored = await store.all(), day = today();
    const own = Object.entries(stored).flatMap(([id, value]) => isCalendarId(id) ? [] : parseHoliday(id, value) ?? []);
    const yearly = calendar.flatMap(holiday => calendarHoliday(holiday, parseCalendarChange(stored[holiday.id]), day) ?? []);
    return { stored, day, own, all: [...own, ...yearly].sort(byDate) };
  }

  /** Stores a change of a calendar holiday. Dates of a year that is over go with it. */
  async function changeCalendar(holiday: CalendarHoliday, known: Awaited<ReturnType<typeof read>>, change: CalendarChange): Promise<HolidayChange | null> {
    const usual = calendarDates(holiday, change, known.day)?.usual;
    const { dates } = change;
    const kept = usual && dates?.year === usual.year && (dates.from !== usual.from || dates.to !== usual.to) ? { dates } : {};
    const next = { on: change.on, ...kept };
    const changed = calendarHoliday(holiday, next, known.day);
    if (!changed) return null;
    await store.put(holiday.id, next);
    return { holiday: changed, holidays: withChanged(known.all, changed) };
  }

  return {
    list: async () => (await read()).all,
    /** Adds a holiday of the admin's own, or changes the one with this id. */
    async save(input: unknown, id?: string): Promise<HolidaySave> {
      const checked = readHoliday(input);
      if ("problems" in checked) return { status: "invalid", problems: checked.problems };
      const { own, all } = await read();
      if (id !== undefined && !own.some(holiday => holiday.id === id)) return { status: "missing" };
      if (id === undefined && own.length >= MAX_HOLIDAYS) return { status: "full" };
      const holiday = { id: id ?? newId(), ...checked.holiday };
      await store.put(holiday.id, checked.holiday);
      return { status: "saved", created: id === undefined, holiday, holidays: withChanged(all, holiday) };
    },
    async setOn(id: string, on: boolean): Promise<HolidayChange | null> {
      const known = await read();
      const yearly = calendar.find(holiday => holiday.id === id);
      if (yearly) return changeCalendar(yearly, known, { ...parseCalendarChange(known.stored[id]), on });
      const found = known.own.find(holiday => holiday.id === id);
      if (!found) return null;
      const { names, decoration, from, to } = found;
      await store.put(id, { names, decoration, from, to, on });
      const holiday = { ...found, on };
      return { holiday, holidays: withChanged(known.all, holiday) };
    },
    /** Gives a calendar holiday other dates for the next time it comes. Null, or the usual dates, take the change back. */
    async setDates(id: string, input: unknown): Promise<HolidaySave> {
      const known = await read();
      const yearly = calendar.find(holiday => holiday.id === id);
      const before = yearly && parseCalendarChange(known.stored[id]);
      const usual = yearly && calendarDates(yearly, before ?? null, known.day)?.usual;
      if (!yearly || !usual) return { status: "missing" };
      const checked = readCalendarDates(input ?? usual, usual);
      if ("problems" in checked) return { status: "invalid", problems: checked.problems };
      const done = await changeCalendar(yearly, known, { on: before?.on ?? true, dates: checked.dates });
      return done ? { status: "saved", created: false, ...done } : { status: "missing" };
    },
    /** Returns the removed holiday as well, so that the log can name it. One of the calendar can only be switched off. */
    async remove(id: string): Promise<HolidayChange | null> {
      const { own, all } = await read();
      const holiday = own.find(item => item.id === id);
      return holiday && await store.remove(id) ? { holiday, holidays: all.filter(item => item.id !== id) } : null;
    },
  };
}
