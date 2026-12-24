import "server-only";

import { randomUUID } from "node:crypto";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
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

const schedule = createPublicSchedule(async () => await holidayService()?.list() ?? usual(tashkentDay(Date.now())), {
  usual, noCopy: process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD,
  // Without a database there is nothing to protect, and the browser tests ask more often.
  limit: redisCredentials() ? READS_PER_MINUTE : Infinity,
});

/** For every visitor. */
export const holidaySchedule = (): Promise<PublicHoliday[]> => schedule(Date.now());
