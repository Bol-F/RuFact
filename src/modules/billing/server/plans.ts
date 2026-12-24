import "server-only";

import { createHmac, randomBytes } from "node:crypto";
import type { AppLocale } from "../../../../lib/i18n.ts";
import type { Entitlement } from "../domain/plans.ts";
import { limitRefusedPayments, redisCredentials } from "../../../../lib/server/rate-limit.ts";
import { createPlanService, PlanError, type PlanPayment, type PlanPreCheckout, type RefundResult } from "../application/plan-service.ts";
import { createRedisPlanStore } from "../infrastructure/plans-store.ts";
import { sessionSecret } from "#src/modules/account/server/session.ts";
import { createTelegramSupportProvider } from "../infrastructure/telegram-payments.ts";
import { createDailyLimit } from "#src/platform/daily-limit.ts";
import { identityKeyPrefix, sharedRedis } from "#src/platform/redis.ts";
import { telegramBotId } from "#src/shared/telegram-identity.ts";

/** Paid checks draw from their own daily pool. Zero or unset means plans cannot be sold at all. */
export function paidDailyPool(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.PAID_DAILY_MAX_REQUESTS ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 100_000 ? parsed : 0;
}

export function plansEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const webhook = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  return env.PLANS_ENABLED === "true" && Boolean(telegramBotId(token)) && Boolean(sessionSecret(env)) &&
    Boolean(webhook && /^[A-Za-z0-9_-]{32,256}$/u.test(webhook)) && Boolean(redisCredentials(env)) && paidDailyPool(env) > 0;
}

/** Every plan record of this bot starts with this. */
export function planKeyPrefix() {
  return identityKeyPrefix("plans", telegramBotId(process.env.TELEGRAM_BOT_TOKEN?.trim()) ?? "no-bot");
}

function service() {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const valid = botToken && telegramBotId(botToken) ? botToken : null;
  const redis = sharedRedis();
  const provider = createTelegramSupportProvider(valid);
  const store = redis && valid ? createRedisPlanStore(redis, planKeyPrefix()) : null;
  return createPlanService({
    enabled: plansEnabled(), now: Date.now,
    store: store && { ...store, approve: input => limitRefusedPayments(input.userId, () => store.approve(input)) },
    randomReference: () => randomBytes(24).toString("base64url"),
    provider: {
      createInvoice: input => provider.createInvoice(input),
      answerPreCheckout: (queryId, approved, message) => provider.answerPreCheckout(queryId, approved, message),
      notify: (chatId, text) => provider.thank(chatId, text),
    },
  });
}

function wrap<T>(run: () => Promise<T>): Promise<T> {
  return run().catch(error => { throw error instanceof PlanError ? error : new PlanError("unavailable"); });
}

export const createPlanInvoice = (input: { plan: unknown; locale: AppLocale; telegramUserId: number }) =>
  wrap(() => service().createPlanInvoice(input));
export const handlePlanPreCheckout = (event: PlanPreCheckout) => wrap(() => service().handlePreCheckout(event));
export const handlePlanPayment = (event: PlanPayment) => wrap(() => service().handleSuccessfulPayment(event));
export const handlePlanRefund = (chargeId: unknown, userId: number): Promise<RefundResult> => wrap(() => service().handleRefund(chargeId, userId));
export const planEntitlementOf = (telegramUserId: number): Promise<Entitlement | null> => service().entitlementOf(telegramUserId);
export const knownPlanEntitlementOf = (telegramUserId: number): Promise<Entitlement | null> => service().knownEntitlementOf(telegramUserId);

/** How often one account may ask the plans page for its own plan. The page asks once when it opens. */
export const PLAN_READS_PER_DAY = 100;
const underPlanLimit = createDailyLimit(PLAN_READS_PER_DAY);

/**
 * The plan of a signed-in visitor, for showing it. A source check asks `planEntitlementOf` itself: it has limits of its
 * own, and paid checks must not depend on how often a page was opened.
 */
export async function planToShow(telegramUserId: number): Promise<Entitlement | null | "limited"> {
  const redis = sharedRedis(), secret = sessionSecret();
  if (!redis || !secret) return null;
  const account = createHmac("sha256", secret).update(`plan-read:${telegramUserId}`, "utf8").digest("hex");
  try {
    if (!await underPlanLimit(`${planKeyPrefix()}reads:${account}`)?.count(redis)) return "limited";
  } catch {
    // The database does not answer. Asking it for the plan as well would only make the page wait twice as long.
    return null;
  }
  return planEntitlementOf(telegramUserId);
}
