import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { Redis } from "@upstash/redis";
import type { AppLocale } from "../../../../lib/i18n.ts";
import type { Entitlement } from "../domain/plans.ts";
import { redisCredentials } from "../../../../lib/server/rate-limit.ts";
import { createPlanService, PlanError, type PlanPayment, type PlanPreCheckout, type RefundResult } from "../application/plan-service.ts";
import { createRedisPlanStore } from "../infrastructure/plans-store.ts";
import { sessionSecret } from "#src/modules/account/server/session.ts";
import { createTelegramSupportProvider, supportBotId } from "../application/support-service.ts";

let redisClient: Redis | undefined;

/** Paid checks draw from their own daily pool. Zero or unset means plans cannot be sold at all. */
export function paidDailyPool(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.PAID_DAILY_MAX_REQUESTS ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 100_000 ? parsed : 0;
}

export function plansEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const webhook = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  return env.PLANS_ENABLED === "true" && Boolean(supportBotId(token)) && Boolean(sessionSecret(env)) &&
    Boolean(webhook && /^[A-Za-z0-9_-]{32,256}$/u.test(webhook)) && Boolean(redisCredentials(env)) && paidDailyPool(env) > 0;
}

export function planNamespace() {
  const namespace = process.env.RATE_LIMIT_NAMESPACE?.trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 48) || "rufact";
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const id = botToken ? supportBotId(botToken) : null;
  const fingerprint = createHash("sha256").update(id ?? "no-bot").digest("hex").slice(0, 16);
  return { namespace, prefix: `${namespace}:plans:${fingerprint}:` };
}

export function planRedis(): Redis | null {
  const credentials = redisCredentials();
  if (!credentials) return null;
  redisClient ??= new Redis({ ...credentials, retry: false, signal: () => AbortSignal.timeout(2500) });
  return redisClient;
}

function service() {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const valid = botToken && supportBotId(botToken) ? botToken : null;
  const redis = planRedis();
  const provider = createTelegramSupportProvider(valid);
  return createPlanService({
    enabled: plansEnabled(), now: Date.now,
    store: redis && valid ? createRedisPlanStore(redis, planNamespace().prefix) : null,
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
