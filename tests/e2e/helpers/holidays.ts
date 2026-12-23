import type { Page } from "@playwright/test";
import type { Decoration } from "../../../src/modules/holidays/domain/holiday.ts";

const TASHKENT_MS = 5 * 60 * 60 * 1000, DAY_MS = 24 * 60 * 60 * 1000;
/** A day in Tashkent, counted from today: -1 is yesterday. */
export const day = (offset: number) => new Date(Date.now() + TASHKENT_MS + offset * DAY_MS).toISOString().slice(0, 10);

export const holidayNames = { uz: "Sinov bayrami", ru: "Пробный праздник", en: "Test holiday" };

/** Answers the public schedule with one holiday, or with none. */
export async function mockHoliday(page: Page, decoration: Decoration | null, from = day(-1), to = day(1)) {
  await page.route("**/holidays.json", route => route.fulfill({
    json: { holidays: decoration ? [{ names: holidayNames, decoration, from, to }] : [] },
  }));
}
