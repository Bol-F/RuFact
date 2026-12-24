import { request, type FullConfig } from "@playwright/test";
import { HOLIDAY_CALENDAR } from "../../../src/modules/holidays/domain/calendar-days.ts";
import { telegramReturn, TEST_ADMIN_ID } from "./admin";

/**
 * Holidays come by themselves, so the pages would look different in the week a test runs. The admin of the test server
 * switches them all off before the first test; tests about decorations bring a holiday of their own.
 */
export default async function plainDays(config: FullConfig) {
  const { baseURL } = config.projects[0].use;
  if (!baseURL) throw new Error("The tests have no address.");
  const site = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, "sec-fetch-site": "same-origin" } });
  try {
    await site.post("/api/auth/telegram", { data: Object.fromEntries(telegramReturn(TEST_ADMIN_ID, "Sinovchi")) });
    for (const { id } of HOLIDAY_CALENDAR) {
      const answer = await site.post("/api/admin/holidays", { data: { action: "switch", id, on: false } });
      if (!answer.ok()) throw new Error(`${id} could not be switched off: ${answer.status()}`);
    }
  } finally { await site.dispose(); }
}
