import { publicSchedule, tashkentDay, type Holiday, type PublicHoliday } from "../domain/holiday.ts";

/** The site itself needs one read in five minutes and one after each change. */
export const READS_PER_MINUTE = 10;

/**
 * The list every visitor gets. Requests that get past the stored copy of `/holidays.json` would each cost a database
 * command, so one server reads the list only this often; above that, they share the last answer.
 */
export function createPublicSchedule(list: () => Promise<Holiday[]>) {
  let minute = 0, reads = 0;
  let latest: Promise<Holiday[]> | undefined;
  return async (now: number): Promise<PublicHoliday[]> => {
    const current = Math.floor(now / 60_000);
    if (current !== minute) { minute = current; reads = 0; }
    if (!latest || reads < READS_PER_MINUTE) { reads += 1; latest = list(); }
    return publicSchedule(await latest, tashkentDay(now));
  };
}
