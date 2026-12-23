import type { Redis } from "@upstash/redis";
import type { HolidayStore } from "../application/holiday-service.ts";

/** One hash holds every holiday, so the public list costs a single command. */
export function createRedisHolidayStore(redis: Redis, namespace: string): HolidayStore {
  const key = `${namespace}:holidays`;
  return {
    all: async () => await redis.hgetall<Record<string, unknown>>(key) ?? {},
    async put(id, holiday) { await redis.hset(key, { [id]: holiday }); },
    remove: async id => await redis.hdel(key, id) === 1,
  };
}

/** For development and the browser tests, which run without a database. Never used in production. */
export function createMemoryHolidayStore(): HolidayStore {
  const holidays = new Map<string, unknown>();
  return {
    all: async () => Object.fromEntries(holidays),
    async put(id, holiday) { holidays.set(id, holiday); },
    remove: async id => holidays.delete(id),
  };
}
