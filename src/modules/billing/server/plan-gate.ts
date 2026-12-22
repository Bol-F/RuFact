import "server-only";

import { limitsFor, type Entitlement } from "../domain/plans.ts";
import { sharedRedis } from "#src/platform/redis.ts";
import { paidDailyPool, planEntitlementOf, planKeyPrefix, plansEnabled } from "./plans.ts";
import type { AnalysisRateLimit } from "../../../../lib/server/rate-limit.ts";

const WINDOW_MS = 5 * 60 * 1000;
const FREE_DAILY_DEFAULT = 3;

const COUNT_SCRIPT = `-- rufact-plan-count-v1
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
`;

function freeDailyLimit(env: Record<string, string | undefined> = process.env) {
  const parsed = Number.parseInt(env.FREE_DAILY_CHECKS ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 10_000 ? parsed : FREE_DAILY_DEFAULT;
}

const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

async function count(key: string, ttlSeconds: number): Promise<number> {
  const redis = sharedRedis();
  if (!redis) throw new Error("no redis");
  const value = await redis.eval(COUNT_SCRIPT, [key], [ttlSeconds]);
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error("bad counter");
  return value;
}

function verdict(allowed: boolean, limit: number, used: number, reset: number): AnalysisRateLimit {
  return { allowed, configured: true, limit, remaining: Math.max(0, limit - used), reset };
}

/**
 * Source-check gate for plan holders. Counts per Telegram id (5-minute window and UTC day) and draws from the
 * separate paid pool last, so a rejected check does not consume the pool. Returns null when the gate cannot decide.
 */
export async function consumePaidCheck(userId: number, entitlement: Entitlement, now = Date.now()): Promise<AnalysisRateLimit | null> {
  const pool = paidDailyPool();
  if (pool <= 0) return null;
  const limits = limitsFor(entitlement);
  const prefix = planKeyPrefix();
  try {
    const window = await count(`${prefix}use:win:${userId}:${Math.floor(now / WINDOW_MS)}`, 600);
    const windowReset = (Math.floor(now / WINDOW_MS) + 1) * WINDOW_MS;
    if (window > limits.windowChecks) return verdict(false, limits.windowChecks, window, windowReset);
    const day = await count(`${prefix}use:day:${userId}:${utcDay(now)}`, 172_800);
    const dayReset = Date.parse(`${utcDay(now)}T00:00:00Z`) + 86_400_000;
    if (day > limits.dailyChecks) return verdict(false, limits.dailyChecks, day, dayReset);
    const used = await count(`${prefix}pool:${utcDay(now)}`, 172_800);
    if (used > pool) return verdict(false, pool, used, dayReset);
    return { ...verdict(true, limits.dailyChecks, day, dayReset), paid: true };
  } catch {
    return null;
  }
}

/** One more credit for the second search of a check that the paid pool already let in. Free checks pay nothing for it. */
export async function takeFromPaidPool(now = Date.now()): Promise<Pick<AnalysisRateLimit, "allowed" | "configured">> {
  try {
    return { allowed: await count(`${planKeyPrefix()}pool:${utcDay(now)}`, 172_800) <= paidDailyPool(), configured: true };
  } catch {
    return { allowed: false, configured: false };
  }
}

/** Free-level daily cap per identifier. Only active when plans are enabled. A counter failure is answered as "not configured". */
export async function consumeFreeDaily(identifier: string, now = Date.now()): Promise<AnalysisRateLimit | null> {
  if (!plansEnabled()) return null;
  const limit = freeDailyLimit();
  try {
    const used = await count(`${planKeyPrefix()}free:day:${identifier}:${utcDay(now)}`, 172_800);
    return verdict(used <= limit, limit, used, Date.parse(`${utcDay(now)}T00:00:00Z`) + 86_400_000);
  } catch {
    // Fail closed: the caller maps this to the existing "protection unavailable" answer instead of silent free access.
    return { allowed: false, configured: false, limit, remaining: 0, reset: now + 60_000 };
  }
}

/**
 * One entry point for web and bot. `userId` is a verified Telegram id (session cookie or signed webhook) or null.
 * Plan holders use their own limits and the paid pool; everyone else keeps the existing limiter, plus the free daily cap.
 */
export async function gateSourceCheck(input: {
  userId: number | null;
  freeIdentifier: string | null;
  fallback: () => Promise<AnalysisRateLimit>;
}): Promise<AnalysisRateLimit> {
  if (!plansEnabled()) return input.fallback();
  if (input.userId !== null) {
    const entitlement = await planEntitlementOf(input.userId);
    if (entitlement) {
      const decision = await consumePaidCheck(input.userId, entitlement);
      if (decision) return decision;
    }
  }
  if (input.freeIdentifier) {
    const free = await consumeFreeDaily(input.freeIdentifier);
    if (free && (!free.allowed || !free.configured)) return free;
  }
  return input.fallback();
}
