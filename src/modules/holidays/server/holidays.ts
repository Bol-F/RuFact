import "server-only";

import { randomUUID } from "node:crypto";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { createDailyLimit } from "#src/platform/daily-limit.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { redisCredentials } from "../../../../lib/server/rate-limit.ts";
import { createHolidayService, type HolidayService, type HolidayStore } from "../application/holiday-service.ts";
import { createPublicSchedule, READS_PER_MINUTE } from "../application/public-schedule.ts";
import { calendarHoliday } from "../domain/calendar.ts";
import { HOLIDAY_CALENDAR } from "../domain/calendar-days.ts";
import { tashkentDay, type PublicHoliday } from "../domain/holiday.ts";
import { createMemoryHolidayStore, createRedisHolidayStore } from "../infrastructure/holiday-store.ts";

// The development server may load this file more than once; the memory has to be the same each time.
const shared = globalThis as typeof globalThis & { rufactHolidayMemory?: HolidayStore };

/** Null when there is no database. Development and the browser tests then keep holidays in memory; production never does. */
export function holidayService(): HolidayService | null {
  const redis = sharedRedis();
  const store = redis ? createRedisHolidayStore(redis, keyNamespace())
    : process.env.NODE_ENV === "production" ? null : shared.rufactHolidayMemory ??= createMemoryHolidayStore();
  return store && createHolidayService({ store, newId: randomUUID, calendar: HOLIDAY_CALENDAR, today: () => tashkentDay(Date.now()) });
}

/** The calendar as it is when the admin has changed nothing. */
const usual = (day: string) => HOLIDAY_CALENDAR.flatMap(holiday => calendarHoliday(holiday, null, day) ?? []);

const noCopy = process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD;

/** For all visitors together: the site itself needs one in five minutes, which is 288, and one after each change. */
const readOfToday = createDailyLimit(1_000);

/**
 * A request can be made to pass the stored copy, and each server has its own limit per minute, so strangers could use up the
 * database's month here. When the day is used up this is an error, not an earlier list: Next.js then keeps its last copy,
 * while this server's own may be from before the admin's latest change. After such a change there is no copy to keep, so the
 * decoration is gone until the next day, those of the calendar too: what the admin has switched off never comes back.
 */
async function countRead() {
  const redis = sharedRedis();
  if (!redis || noCopy) return;
  if (!await readOfToday(`${keyNamespace()}:requests:holidays`)?.count(redis)) throw new Error("The list of holidays was read too often today.");
}

const schedule = createPublicSchedule(async () => { await countRead(); return await holidayService()?.list() ?? usual(tashkentDay(Date.now())); }, {
  usual, noCopy,
  // Without a database there is nothing to protect, and the browser tests ask more often.
  limit: redisCredentials() ? READS_PER_MINUTE : Infinity,
});

/** For every visitor. */
export const holidaySchedule = (): Promise<PublicHoliday[]> => schedule(Date.now());
