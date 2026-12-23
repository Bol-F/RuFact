import { MAX_HOLIDAYS, parseHoliday, readHoliday, type Holiday, type HolidayDraft, type HolidayProblems } from "../domain/holiday.ts";

export interface HolidayStore {
  all(): Promise<Record<string, unknown>>;
  put(id: string, holiday: HolidayDraft): Promise<void>;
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

export function createHolidayService({ store, newId }: { store: HolidayStore; newId: () => string }) {
  async function list(): Promise<Holiday[]> {
    return Object.entries(await store.all()).flatMap(([id, value]) => parseHoliday(id, value) ?? []).sort(byDate);
  }

  return {
    list,
    /** Adds a holiday, or changes the one with this id. */
    async save(input: unknown, id?: string): Promise<HolidaySave> {
      const read = readHoliday(input);
      if ("problems" in read) return { status: "invalid", problems: read.problems };
      const known = await list();
      if (id !== undefined && !known.some(holiday => holiday.id === id)) return { status: "missing" };
      if (id === undefined && known.length >= MAX_HOLIDAYS) return { status: "full" };
      const holiday = { id: id ?? newId(), ...read.holiday };
      await store.put(holiday.id, read.holiday);
      return { status: "saved", created: id === undefined, holiday, holidays: withChanged(known, holiday) };
    },
    async setOn(id: string, on: boolean): Promise<HolidayChange | null> {
      const known = await list();
      const found = known.find(holiday => holiday.id === id);
      if (!found) return null;
      const { names, decoration, from, to } = found;
      await store.put(id, { names, decoration, from, to, on });
      const holiday = { ...found, on };
      return { holiday, holidays: withChanged(known, holiday) };
    },
    /** Returns the removed holiday as well, so that the log can name it. */
    async remove(id: string): Promise<HolidayChange | null> {
      const known = await list();
      const holiday = known.find(item => item.id === id);
      return holiday && await store.remove(id) ? { holiday, holidays: known.filter(item => item.id !== id) } : null;
    },
  };
}
