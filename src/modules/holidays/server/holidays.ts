import "server-only";

import { randomUUID } from "node:crypto";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { createHolidayService, type HolidayService, type HolidayStore } from "../application/holiday-service.ts";
import { publicSchedule, tashkentDay, type PublicHoliday } from "../domain/holiday.ts";
import { createMemoryHolidayStore, createRedisHolidayStore } from "../infrastructure/holiday-store.ts";

// The development server may load this file more than once; the memory has to be the same each time.
const shared = globalThis as typeof globalThis & { rufactHolidayMemory?: HolidayStore };

/** Null when there is no database. Development and the browser tests then keep holidays in memory; production never does. */
export function holidayService(): HolidayService | null {
  const redis = sharedRedis();
  const store = redis ? createRedisHolidayStore(redis, `${keyNamespace()}:holidays`)
    : process.env.NODE_ENV === "production" ? null : shared.rufactHolidayMemory ??= createMemoryHolidayStore();
  return store && createHolidayService({ store, newId: randomUUID });
}

/** For every visitor. A decoration is never worth an error page, so any trouble means an empty list. */
export async function holidaySchedule(now = Date.now()): Promise<PublicHoliday[]> {
  try {
    const service = holidayService();
    return service ? publicSchedule(await service.list(), tashkentDay(now)) : [];
  } catch { return []; }
}
