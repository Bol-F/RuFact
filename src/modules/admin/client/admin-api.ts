import type { SignIn } from "#src/modules/activity/domain/activity.ts";
import type { Holiday, HolidayDraft, HolidayProblems } from "#src/modules/holidays/domain/holiday.ts";
import type { AdminLogEntry } from "../domain/admin-log.ts";

export type HolidayRequest =
  | { action: "save"; id?: string; holiday: HolidayDraft }
  | { action: "switch"; id: string; on: boolean }
  | { action: "remove"; id: string };
export interface HolidayAnswer { holidays?: Holiday[]; log?: AdminLogEntry[]; error?: string; problems?: HolidayProblems }

export type SignInRequest = { action: "end-session"; account: string; session: string } | { action: "end-all"; account: string };
export interface SignInAnswer { signIns?: SignIn[]; error?: string }

async function ask<T>(path: string, change: unknown): Promise<T | { error: string }> {
  try {
    const response = await fetch(path, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
    });
    // Signed out in another tab: to the server this browser is a stranger now.
    if (response.status === 404) return { error: "signedOut" };
    return await response.json() as T;
  } catch { return { error: "other" }; }
}

export const changeHolidays = (change: HolidayRequest): Promise<HolidayAnswer> => ask("/api/admin/holidays", change);
export const endSignIns = (request: SignInRequest): Promise<SignInAnswer> => ask("/api/admin/accounts", request);
