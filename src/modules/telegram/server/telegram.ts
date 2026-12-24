import "server-only";

import { randomUUID } from "node:crypto";
import { getGeminiAssessment, getTableAssessment, isGeminiReviewConfigured } from "../../../../lib/server/gemini-review.ts";
import { rateLimitTelegramChat, rateLimitTelegramInternet, rateLimitTelegramRequest, rateLimitTelegramSupport } from "../../../../lib/server/rate-limit.ts";
import { handleTelegramMessage, handleTelegramPaymentUpdate } from "../application/handle-message.ts";
import type { TelegramMessage, TelegramPaymentUpdate } from "../application/updates.ts";
import { sendMessage, sendTyping } from "../infrastructure/bot-api.ts";
import { countMessage, forgetPlan, isMoreOfAlbum } from "./daily-messages.ts";
import { createTelegramStore } from "../infrastructure/store.ts";
import { botUserKey, telegramPerson } from "./bot-account.ts";
import { isTelegramLoginRequest, telegramAgreementKeyboard, telegramButtonCommand, telegramKeyboard, telegramLoginKeyboard } from "../copy/telegram-ui.ts";
import { loginBotUsername } from "#src/modules/account/server/history.ts";
import { agreeInBot, endInBot, recordAction } from "#src/modules/activity/server/activity.ts";
import { sessionSecret } from "#src/modules/account/server/session.ts";
import { getAiChatReply } from "#src/modules/chat/server/ai-chat.ts";
import { createStarsInvoice, getSupportAvailability, handleStarsPreCheckout, handleStarsSuccessfulPayment } from "#src/modules/billing/server/support.ts";
import { handlePlanPayment, handlePlanPreCheckout, handlePlanRefund } from "#src/modules/billing/server/plans.ts";
import { gateSourceCheck } from "#src/modules/billing/server/plan-gate.ts";
import { isPlanPayload } from "#src/modules/billing/application/plan-service.ts";
import { readBooleanFlag } from "../../../../lib/verify/flags.ts";
import { tashkentDate } from "../../../../lib/verify/temporal.ts";

/** Called only after the webhook authenticates the event and handles payment updates. */
export function telegramForwardPolicy() {
  return readBooleanFlag(process.env.TELEGRAM_FORWARD_ORIGIN_ENABLED)
    ? { referenceDate: tashkentDate(Date.now()) } : undefined;
}

export async function processTelegramMessage(message: TelegramMessage, botToken: string) {
  const secret = process.env.RATE_LIMIT_HASH_SECRET?.trim();
  if (process.env.NODE_ENV === "production" && (!secret || secret.length < 32)) throw new Error("Telegram protection is not configured");
  if (isMoreOfAlbum(message)) return "done";
  // Telegram hides "typing" after five seconds, and a source check takes longer.
  let typing: ReturnType<typeof setInterval> | undefined;
  const stopTyping = () => clearInterval(typing);
  const showTyping = async () => {
    await sendTyping(botToken, message.chatId);
  };
  let paid = false;
  const loginOn = Boolean(sessionSecret() && loginBotUsername());
  return handleTelegramMessage(message, {
    store: createTelegramStore(botToken),
    userKey: botUserKey,
    answered: kind => recordAction(message.chatId, kind === "chat" ? "bot-chat" : "bot-check"),
    agreed: async () => agreeInBot(await telegramPerson(message.chatId)),
    forgotten: () => endInBot(message.chatId),
    lockToken: randomUUID,
    today: (identifier, deletes) => countMessage(botToken, message.chatId, identifier, deletes),
    limit: async (identifier, internet) => {
      if (!internet) return rateLimitTelegramRequest(identifier);
      // Private chats only: a positive chat id is the verified Telegram user id from the signed webhook.
      const decision = await gateSourceCheck({ userId: message.chatId > 0 ? message.chatId : null, freeIdentifier: identifier, fallback: () => rateLimitTelegramInternet(identifier) });
      paid = decision.paid === true;
      return decision;
    },
    chatLimit: rateLimitTelegramChat,
    // The check knows its own end a little before it is stopped, so it can still say why it has no answer.
    assess: (text, locale, postedOn) => getGeminiAssessment(text, locale, AbortSignal.timeout(25_000), undefined, undefined,
      { deadlineAt: performance.now() + 24_500, route: "bot", paid, postedOn }),
    // With the source check switched off nothing is answered from a table either.
    assessFree: async (text, locale, postedOn) => isGeminiReviewConfigured() ? getTableAssessment(text, locale, { postedOn, route: "bot", signal: AbortSignal.timeout(8_000) }) : null,
    chat: (messages, locale) => getAiChatReply(messages, locale, undefined, "telegram"),
    webUrl: process.env.TELEGRAM_WEB_APP_URL?.trim() || undefined,
    support: {
      ...getSupportAvailability(),
      limit: rateLimitTelegramSupport,
      createInvoice: createStarsInvoice,
    },
    login: loginOn,
    typing: async () => {
      stopTyping();
      typing = setInterval(() => { showTyping().catch(() => {}); }, 4500);
      await showTyping();
    },
    send: async (incoming, text, locale, chatMode, agreed) => {
      stopTyping();
      const command = telegramButtonCommand(incoming.text), { starsEnabled } = getSupportAvailability();
      const donating = starsEnabled && /^\/donate(?:@[A-Za-z0-9_]+)?$/iu.test(command);
      const webUrl = process.env.TELEGRAM_WEB_APP_URL?.trim() || "https://rufact.vercel.app";
      const url = new URL(webUrl);
      if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid Telegram website URL");
      await sendMessage(botToken, {
        chat_id: incoming.chatId,
        text,
        parse_mode: "HTML",
        // Chat reads as one conversation; assessments retain their quoted input.
        ...(chatMode ? {} : { reply_parameters: { message_id: incoming.messageId, allow_sending_without_reply: true } }),
        link_preview_options: { is_disabled: true },
        reply_markup: loginOn && isTelegramLoginRequest(incoming.text) ? telegramLoginKeyboard(locale, url.href, incoming.text)
          : chatMode === undefined ? undefined
          // A donation needs no agreement, so its amounts are offered either way.
          : !agreed && !donating ? telegramAgreementKeyboard(locale, command === "/language")
          : telegramKeyboard(locale, url.href, command === "/language", chatMode, donating, starsEnabled),
      });
    },
  }).finally(stopTyping);
}

/** Confirmed money events never pass through message or AI quota gates. */
export async function processTelegramPayment(update: TelegramPaymentUpdate) {
  await handleTelegramPaymentUpdate(update, {
    // Plan invoices carry their own payload prefix and their own records; the two flows never share state.
    preCheckout: event => isPlanPayload(event.invoicePayload) ? handlePlanPreCheckout(event) : handleStarsPreCheckout(event),
    successfulPayment: async event => {
      if (!isPlanPayload(event.invoicePayload)) return handleStarsSuccessfulPayment(event);
      await handlePlanPayment(event);
      forgetPlan(event.userId);
    },
    // Voluntary support grants nothing, so only plan refunds need to revoke anything.
    refundedPayment: async event => { if (isPlanPayload(event.invoicePayload)) await handlePlanRefund(event.telegramPaymentChargeId, event.chatId); },
  });
}
