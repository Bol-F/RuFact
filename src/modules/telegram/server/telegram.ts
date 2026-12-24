import "server-only";

import { createHmac, randomUUID } from "node:crypto";
import { getGeminiAssessment, getTableAssessment, isGeminiReviewConfigured } from "../../../../lib/server/gemini-review.ts";
import { rateLimitTelegramChat, rateLimitTelegramInternet, rateLimitTelegramRequest, rateLimitTelegramSupport } from "../../../../lib/server/rate-limit.ts";
import { conversationKeys, handleTelegramMessage, handleTelegramPaymentUpdate } from "../application/handle-message.ts";
import type { TelegramMessage, TelegramPaymentUpdate } from "../application/updates.ts";
import { privateChatName, sendMessage, sendTyping } from "../infrastructure/bot-api.ts";
import { createTelegramStore } from "../infrastructure/store.ts";
import { isTelegramLoginRequest, telegramButtonCommand, telegramKeyboard, telegramLoginKeyboard } from "../copy/telegram-ui.ts";
import { loginBotUsername } from "#src/modules/account/server/history.ts";
import type { Person } from "#src/modules/activity/domain/activity.ts";
import { recordAction } from "#src/modules/activity/server/activity.ts";
import { sessionSecret } from "#src/modules/account/server/session.ts";
import { getAiChatReply } from "#src/modules/chat/server/ai-chat.ts";
import { createStarsInvoice, getSupportAvailability, handleStarsPreCheckout, handleStarsSuccessfulPayment } from "#src/modules/billing/server/support.ts";
import { handlePlanPayment, handlePlanPreCheckout, handlePlanRefund } from "#src/modules/billing/server/plans.ts";
import { gateSourceCheck } from "#src/modules/billing/server/plan-gate.ts";
import { isPlanPayload } from "#src/modules/billing/application/plan-service.ts";
import { plainName } from "#src/shared/plain-name.ts";
import { readBooleanFlag } from "../../../../lib/verify/flags.ts";
import { tashkentDate } from "../../../../lib/verify/temporal.ts";

/** Called only after the webhook authenticates the event and handles payment updates. */
export function telegramForwardPolicy() {
  return readBooleanFlag(process.env.TELEGRAM_FORWARD_ORIGIN_ENABLED)
    ? { referenceDate: tashkentDate(Date.now()) } : undefined;
}

/** Names a person in the bot's own records and limits, by a keyed hash. */
const botUserKey = (id: number) => createHmac("sha256", process.env.RATE_LIMIT_HASH_SECRET?.trim() || "local-telegram-development").update(String(id)).digest("hex");

/** Deletes what the bot remembers about a person: the language, the chat and its mode. The same as /forget in the bot. */
export async function forgetBotSettings(userId: number) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (botToken) await createTelegramStore(botToken).removeMany(Object.values(conversationKeys(botUserKey(userId))));
}

/** The first name and @username from Telegram, or only the ID when Telegram does not answer. */
export async function telegramPerson(userId: number): Promise<Person> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const found = botToken ? await privateChatName(botToken, userId) : null;
  const name = plainName(found?.first_name, 64), username = plainName(found?.username, 32);
  return { id: userId, ...(name && { name }), ...(username && { username }) };
}

export async function processTelegramMessage(message: TelegramMessage, botToken: string) {
  const secret = process.env.RATE_LIMIT_HASH_SECRET?.trim();
  if (process.env.NODE_ENV === "production" && (!secret || secret.length < 32)) throw new Error("Telegram protection is not configured");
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
    lockToken: randomUUID,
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
    send: async (incoming, text, locale, chatMode) => {
      stopTyping();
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
        reply_markup: loginOn && isTelegramLoginRequest(incoming.text) ? telegramLoginKeyboard(locale, url.href, incoming.text) : telegramKeyboard(locale, url.href, telegramButtonCommand(incoming.text) === "/language", chatMode,
          /^\/donate(?:@[A-Za-z0-9_]+)?$/i.test(telegramButtonCommand(incoming.text)) && getSupportAvailability().starsEnabled,
          getSupportAvailability().starsEnabled),
      });
    },
  }).finally(stopTyping);
}

/** Confirmed money events never pass through message or AI quota gates. */
export async function processTelegramPayment(update: TelegramPaymentUpdate) {
  await handleTelegramPaymentUpdate(update, {
    // Plan invoices carry their own payload prefix and their own records; the two flows never share state.
    preCheckout: event => isPlanPayload(event.invoicePayload) ? handlePlanPreCheckout(event) : handleStarsPreCheckout(event),
    successfulPayment: event => isPlanPayload(event.invoicePayload) ? handlePlanPayment(event) : handleStarsSuccessfulPayment(event),
    // Voluntary support grants nothing, so only plan refunds need to revoke anything.
    refundedPayment: async event => { if (isPlanPayload(event.invoicePayload)) await handlePlanRefund(event.telegramPaymentChargeId, event.chatId); },
  });
}
