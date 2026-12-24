import { publicSchedule, tashkentDay, type Holiday, type PublicHoliday } from "../domain/holiday.ts";

/** The site itself needs one read in five minutes and one after each change. */
export const READS_PER_MINUTE = 10;

/**
 * The list every visitor gets. Requests that get past the stored copy of `/holidays.json` would each cost a database
 * command, so one server reads the list only this often; above that, they share the last answer.
 *
 * On the live site a database that does not answer has to be an error here: Next.js then keeps the last good copy and asks
 * again, but it would store a wrong list and change the decoration for everybody. `noCopy` is for a build and the
 * development server: they have no earlier copy to keep, and a decoration is no reason to fail. They get the calendar as it
 * is without the admin's changes.
 */
export function createPublicSchedule(
  list: () => Promise<Holiday[]>,
  { noCopy = false, limit = READS_PER_MINUTE, usual }: { noCopy?: boolean; limit?: number; usual?: (day: string) => Holiday[] } = {},
) {
  let minute = 0, reads = 0;
  let latest: Promise<Holiday[]> | undefined;
  return async (now: number): Promise<PublicHoliday[]> => {
    const current = Math.floor(now / 60_000);
    if (current !== minute) { minute = current; reads = 0; }
    if (!latest || reads < limit) { reads += 1; latest = list(); }
    try {
      return publicSchedule(await latest, tashkentDay(now));
    } catch (error) {
      if (noCopy) return publicSchedule(usual?.(tashkentDay(now)) ?? [], tashkentDay(now));
      throw error;
    }
  };
}
