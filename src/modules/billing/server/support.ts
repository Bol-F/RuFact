import "server-only";

import { randomBytes } from "node:crypto";
import { limitRefusedPayments } from "#src/platform/rate-limit.ts";
import { afterResponse } from "#src/platform/after-response.ts";
import { identityKeyPrefix, sharedRedis } from "#src/platform/redis.ts";
import { createTelegramSupportProvider } from "../infrastructure/telegram-payments.ts";
import { telegramBotId } from "#src/shared/telegram-identity.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { SupportAvailability } from "../domain/support.ts";
import { createRedisSupportStore } from "../infrastructure/support-store.ts";
import {
  createSupportService, supportAvailabilityFromEnvironment, SupportError,
  type SupportPreCheckoutEvent, type SupportSuccessfulPaymentEvent,
} from "../application/support-service.ts";

export function getSupportAvailability(): SupportAvailability {
  // SUPPORT_WALLET_ENABLED cannot activate an unimplemented, unreviewed payment provider.
  return supportAvailabilityFromEnvironment(process.env);
}

function service() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const botId = telegramBotId(token);
  const redis = botId ? sharedRedis() : null;
  // Stable across token rotation: delayed receipts/refunds belong to the bot, not its current credential.
  const store = redis && botId ? createRedisSupportStore(redis, identityKeyPrefix("support", botId)) : null;
  return createSupportService({
    enabled: getSupportAvailability().starsEnabled, now: Date.now,
    store: store && { ...store, approve: input => limitRefusedPayments(input.userId, () => store.approve(input), afterResponse) },
    randomReference: () => randomBytes(24).toString("base64url"),
    provider: createTelegramSupportProvider(token && botId ? token : null),
  });
}

export async function createStarsInvoice(input: { amount: number; locale: AppLocale; telegramUserId?: number }): Promise<{ url: string }> {
  try { return await service().createStarsInvoice(input); }
  catch (error) { if (error instanceof SupportError) throw error; throw new SupportError("unavailable"); }
}

export async function handleStarsPreCheckout(event: SupportPreCheckoutEvent): Promise<void> {
  try { await service().handleStarsPreCheckout(event); }
  catch (error) { if (error instanceof SupportError) throw error; throw new SupportError("unavailable"); }
}

export async function handleStarsSuccessfulPayment(event: SupportSuccessfulPaymentEvent): Promise<void> {
  try { await service().handleStarsSuccessfulPayment(event); }
  catch (error) { if (error instanceof SupportError) throw error; throw new SupportError("unavailable"); }
}
