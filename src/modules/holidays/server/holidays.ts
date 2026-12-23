import "server-only";

import { randomUUID } from "node:crypto";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { createHolidayService, type HolidayService, type HolidayStore } from "../application/holiday-service.ts";
import { createPublicSchedule } from "../application/public-schedule.ts";
import { publicSchedule, tashkentDay, type PublicHoliday } from "../domain/holiday.ts";
import { createMemoryHolidayStore, createRedisHolidayStore } from "../infrastructure/holiday-store.ts";

// The development server may load this file more than once; the memory has to be the same each time.
const shared = globalThis as typeof globalThis & { rufactHolidayMemory?: HolidayStore };

/** Null when there is no database. Development and the browser tests then keep holidays in memory; production never does. */
export function holidayService(): HolidayService | null {
  const redis = sharedRedis();
  const store = redis ? createRedisHolidayStore(redis, keyNamespace())
    : process.env.NODE_ENV === "production" ? null : shared.rufactHolidayMemory ??= createMemoryHolidayStore();
  return store && createHolidayService({ store, newId: randomUUID });
}

let schedule: ReturnType<typeof createPublicSchedule> | undefined;

/**
 * For every visitor. While the site runs, a database that does not answer has to be an error here: Next.js then keeps the
 * last good copy and asks again, but it would store an empty list and take the decoration down for everybody. Only a build
 * gets the empty list, because it has no earlier copy and must not fail over a decoration.
 */
export async function holidaySchedule(now = Date.now()): Promise<PublicHoliday[]> {
  try {
    const service = holidayService();
    if (!service) return [];
    // Without a database there is nothing to protect, and the browser tests ask more often.
    return sharedRedis() ? await (schedule ??= createPublicSchedule(service.list))(now) : publicSchedule(await service.list(), tashkentDay(now));
  } catch (error) {
    if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return [];
    throw error;
  }
}
