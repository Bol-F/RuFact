import type { Holiday, HolidayDraft, HolidayProblems } from "#src/modules/holidays/domain/holiday.ts";
import type { AdminLogEntry } from "../domain/admin-log.ts";

export type HolidayRequest =
  | { action: "save"; id?: string; holiday: HolidayDraft }
  | { action: "switch"; id: string; on: boolean }
  | { action: "remove"; id: string };
export interface HolidayAnswer { holidays?: Holiday[]; log?: AdminLogEntry[]; error?: string; problems?: HolidayProblems }

export async function changeHolidays(change: HolidayRequest): Promise<HolidayAnswer> {
  try {
    const response = await fetch("/api/admin/holidays", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
    });
    // Signed out in another tab: the server no longer knows this browser as the admin's.
    if (response.status === 404) return { error: "confirm" };
    return await response.json() as HolidayAnswer;
  } catch { return { error: "other" }; }
}
