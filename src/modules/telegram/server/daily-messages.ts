import "server-only";

import type { DayOfMessages } from "../application/handle-message.ts";
import { PLAN_IDS, PLANS, type PlanId } from "#src/modules/billing/domain/plans.ts";
import { planEntitlementOf, plansEnabled } from "#src/modules/billing/server/plans.ts";
import { createDailyLimit } from "#src/platform/daily-limit.ts";
import { identityKeyPrefix, sharedRedis } from "#src/platform/redis.ts";

/**
 * How many messages of one person the bot takes in a UTC day. The database is a free plan with 500,000 commands a month
 * for the whole site, and a message costs at least 20. What the fullest honest day needs: docs/SECURITY.md.
 */
const MESSAGES_PER_DAY = 100;
/** /stop and /forget delete what the bot remembers about a person, so they still work on a day that is used up. */
const DELETIONS_PER_DAY = 10;
const PLAN_MEMORY_MS = 5 * 60 * 1000;
const NOTICE_MS = 60 * 1000;

const messages = createDailyLimit(MESSAGES_PER_DAY);
const deletions = createDailyLimit(DELETIONS_PER_DAY);
/** Whoever has a plan gets its checks on top, or the bot would refuse what was paid for. */
const planMessages = new Map(PLAN_IDS.map(plan => [plan, createDailyLimit(PLANS[plan].dailyChecks)]));
const plans = new Map<number, { plan: Promise<PlanId | null>; until: number }>();
const told = new Map<number, number>();

/** Asked only for somebody who has used up the rest, and remembered, so that a flood of messages does not ask each time. */
function planOf(userId: number) {
  const known = plans.get(userId);
  if (known && known.until > Date.now()) return known.plan;
  const plan = planEntitlementOf(userId).then(entitlement => entitlement?.plan ?? null);
  plans.set(userId, { plan, until: Date.now() + PLAN_MEMORY_MS });
  return plan;
}

/**
 * Counts one message in the day of its sender. `account` names the sender by a keyed hash, `deletes` marks a message that
 * only deletes. Trouble with the database is an error, and Telegram delivers again.
 */
export async function countMessage(botToken: string, userId: number, account: string, deletes: boolean): Promise<DayOfMessages> {
  const redis = sharedRedis();
  // Only local development runs without a database, and there is nothing to protect there.
  if (!redis) return "open";
  const day = `${identityKeyPrefix("telegram", botToken)}day:${account}`;
  if (await messages(day)?.count(redis)) return "open";
  if (deletes && await deletions(`${day}:deletions`)?.count(redis)) return "open";
  const plan = plansEnabled() ? await planOf(userId) : null;
  if (plan && await planMessages.get(plan)!(`${day}:plan`)?.count(redis)) return "open";
  if ((told.get(userId) ?? 0) > Date.now() - NOTICE_MS) return "told";
  told.set(userId, Date.now());
  return "used-up";
}
