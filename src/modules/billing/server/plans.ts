import "server-only";

import { randomBytes } from "node:crypto";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { Entitlement } from "../domain/plans.ts";
import { limitRefusedPayments, redisCredentials } from "#src/platform/rate-limit.ts";
import { safeSupportContactUrl } from "../application/support-service.ts";
import { createPlanService, PlanError, type PlanPayment, type PlanPreCheckout, type RefundResult } from "../application/plan-service.ts";
import { createRedisPlanStore } from "../infrastructure/plans-store.ts";
import { recordAction } from "#src/modules/activity/server/activity.ts";
import { sessionSecret } from "#src/modules/account/server/session.ts";
import { createTelegramSupportProvider } from "../infrastructure/telegram-payments.ts";
import { afterResponse } from "#src/platform/after-response.ts";
import { identityKeyPrefix, sharedRedis } from "#src/platform/redis.ts";
import { telegramBotId } from "#src/shared/telegram-identity.ts";

/** Paid checks draw from their own daily pool. Zero or unset means plans cannot be sold at all. */
export function paidDailyPool(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.PAID_DAILY_MAX_REQUESTS ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 100_000 ? parsed : 0;
}

/**
 * Plans are on sale only with everything a sale needs. That includes an address for payment help, because whoever paid must
 * be able to ask for a refund, and the secret of the invoice limits, without which production refuses every invoice.
 */
export function plansEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const webhook = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const hashSecret = env.RATE_LIMIT_HASH_SECRET?.trim();
  return env.PLANS_ENABLED === "true" && Boolean(telegramBotId(token)) && Boolean(sessionSecret(env)) &&
    Boolean(webhook && /^[A-Za-z0-9_-]{32,256}$/u.test(webhook)) && Boolean(redisCredentials(env)) && paidDailyPool(env) > 0 &&
    Boolean(hashSecret && hashSecret.length >= 32) && safeSupportContactUrl(env.SUPPORT_CONTACT_URL?.trim()) !== null;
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
    store: store && { ...store, approve: input => limitRefusedPayments(input.userId, () => store.approve(input), afterResponse) },
    randomReference: () => randomBytes(24).toString("base64url"),
    granted: userId => recordAction(userId, "plan"),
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
export const planEntitlementsOf = (telegramUserIds: number[]) => service().entitlementsOf(telegramUserIds);
export const planEntitlementOf = (telegramUserId: number): Promise<Entitlement | null> => service().entitlementOf(telegramUserId);
export const knownPlanEntitlementOf = (telegramUserId: number): Promise<Entitlement | null> => service().knownEntitlementOf(telegramUserId);
