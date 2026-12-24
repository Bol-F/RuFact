import { timingSafeEqual } from "node:crypto";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { parseChannelForward, resolveTelegramOrigin } from "#src/modules/sources/domain/telegram-origin.ts";
import { tashkentDate } from "#src/shared/dates.ts";
import { REGISTRY_ENTRIES } from "#src/modules/sources/domain/registry/registry.generated.ts";
import type { RegistryEntry } from "#src/modules/sources/domain/registry/types.ts";
import { richMessageText } from "./rich-message.ts";

interface ForwardPolicy {
  referenceDate: string;
  /** Internal registry override for offline tests only. Never accepted as a webhook field. */
  entries?: readonly RegistryEntry[];
}

export interface ReviewedForward {
  origin: unknown;
  names: RegistryEntry["names"];
  date: string;
}

export interface TelegramMessage {
  updateId: number;
  chatId: number;
  messageId: number;
  text: string;
  language: AppLocale;
  /** Photos that were sent together share this ID, and at most one of them carries the text. */
  album?: string;
  /** A forwarded post is always checked, even while AI chat is on. */
  forwarded?: true;
  /** Absent when disabled or not a channel forward, null for a channel we could not authenticate. */
  forwardedFrom?: ReviewedForward | null;
  /** The day a channel published the forwarded post. Telegram states it, whoever owns the channel. */
  postedOn?: string;
}

export function verifyTelegramSecret(received: string | null, expected: string | undefined) {
  if (!expected || !/^[A-Za-z0-9_-]{32,256}$/.test(expected) || !received) return false;
  const left = Buffer.from(received);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function channelNotice(origin: unknown, policy?: ForwardPolicy): ReviewedForward | null | undefined {
  if (!policy || !origin || typeof origin !== "object" || !("type" in origin) || origin.type !== "channel") return;
  const entries = policy.entries ?? REGISTRY_ENTRIES;
  const identity = resolveTelegramOrigin(origin, policy.referenceDate, entries);
  if (!identity) return null;
  const entry = entries.find(item => item.id === identity.registryId);
  return entry ? { names: entry.names, date: identity.date, origin: {
    type: "channel", message_id: identity.messageId, date: "date" in origin ? origin.date : undefined,
    chat: { id: identity.peerId, type: "channel" },
  } } : null;
}

export function parseTelegramUpdate(value: unknown, policy?: ForwardPolicy): TelegramMessage | null {
  if (!value || typeof value !== "object") return null;
  const update = value as Record<string, unknown>;
  // Payment service messages must never become empty fact-check requests, even
  // if their payment fields are malformed or an alternate caller uses this parser.
  if (parseTelegramPaymentUpdate(value)) return null;
  if (!Number.isSafeInteger(update.update_id) || (update.update_id as number) < 0) return null;
  if (!update.message || typeof update.message !== "object") return null;
  const message = update.message as Record<string, unknown>;
  const chat = message.chat as Record<string, unknown> | undefined;
  const from = message.from as Record<string, unknown> | undefined;
  if (!chat || chat.type !== "private" || !Number.isSafeInteger(chat.id) || (chat.id as number) <= 0 || !from || from.is_bot !== false || from.id !== chat.id) return null;
  if (!Number.isSafeInteger(message.message_id) || (message.message_id as number) <= 0) return null;
  const language = typeof from.language_code === "string" ? from.language_code.split("-", 1)[0] : "uz";
  const forwardedFrom = channelNotice(message.forward_origin, policy);
  const postedOn = parseChannelForward(message.forward_origin, policy?.referenceDate ?? tashkentDate(Date.now()))?.date;
  return {
    updateId: update.update_id as number,
    chatId: chat.id as number,
    messageId: message.message_id as number,
    text: typeof message.text === "string" ? message.text.trim() : typeof message.caption === "string" ? message.caption.trim() : richMessageText(message.rich_message),
    language: language === "ru" || language === "en" ? language : "uz",
    ...(typeof message.media_group_id === "string" ? { album: message.media_group_id } : {}),
    ...(record(message.forward_origin) ? { forwarded: true as const } : {}),
    ...(forwardedFrom !== undefined ? { forwardedFrom } : {}),
    ...(postedOn ? { postedOn } : {}),
  };
}

export interface TelegramPreCheckoutEvent {
  queryId: string;
  userId: number;
  currency: string;
  totalAmount: number;
  invoicePayload: string;
  languageCode?: string;
}

export interface TelegramSuccessfulPaymentEvent {
  chatId: number;
  userId: number;
  currency: string;
  totalAmount: number;
  invoicePayload: string;
  telegramPaymentChargeId: string;
  providerPaymentChargeId?: string;
}

export interface TelegramRefundedPaymentEvent {
  chatId: number;
  invoicePayload: string;
  telegramPaymentChargeId: string;
}

export type TelegramPaymentUpdate =
  | { kind: "pre_checkout"; event: TelegramPreCheckoutEvent }
  | { kind: "successful_payment"; event: TelegramSuccessfulPaymentEvent }
  | { kind: "refunded_payment"; event: TelegramRefundedPaymentEvent }
  | { kind: "ignored_payment" };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function boundedPaymentString(value: unknown, maxBytes: number) {
  return typeof value === "string" && value.length > 0 && Buffer.byteLength(value, "utf8") <= maxBytes && !/[\u0000-\u001f\u007f]/u.test(value) ? value : null;
}

/** Separately discriminates financial updates before chat parsing or AI limits. */
export function parseTelegramPaymentUpdate(value: unknown): TelegramPaymentUpdate | null {
  const update = record(value);
  if (!update) return null;
  const message = record(update.message);
  const edited = record(update.edited_message);
  const hasCheckout = Object.hasOwn(update, "pre_checkout_query");
  const hasPayment = !!message && Object.hasOwn(message, "successful_payment");
  const editedPayment = !!edited && Object.hasOwn(edited, "successful_payment");
  const hasRefund = !!message && Object.hasOwn(message, "refunded_payment");
  if (!hasCheckout && !hasPayment && !editedPayment && !hasRefund) return null;
  const ignored: TelegramPaymentUpdate = { kind: "ignored_payment" };
  if (!Number.isSafeInteger(update.update_id) || (update.update_id as number) < 0 || editedPayment
    || Object.keys(update).length !== 2 || (hasCheckout && !!message)) return ignored;
  if (hasCheckout) {
    const query = record(update.pre_checkout_query);
    const from = record(query?.from);
    const queryId = boundedPaymentString(query?.id, 256);
    if (!query || !queryId || !from || from.is_bot !== false || !Number.isSafeInteger(from.id) || (from.id as number) <= 0) return ignored;
    const languageCode = boundedPaymentString(from.language_code, 32);
    // Preserve a valid query ID so malformed financial fields receive an explicit
    // refusal within Telegram's deadline instead of falling through to AI chat.
    return { kind: "pre_checkout", event: {
      queryId, userId: from.id as number,
      currency: boundedPaymentString(query.currency, 16) ?? "",
      totalAmount: Number.isSafeInteger(query.total_amount) ? query.total_amount as number : -1,
      invoicePayload: boundedPaymentString(query.invoice_payload, 128) ?? "",
      ...(languageCode && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(languageCode) ? { languageCode } : {}),
    } };
  }
  if (!message) return ignored;
  if (hasRefund) {
    // Service message; its `from` is not documented, so identity comes from the private chat id only.
    const chat = record(message.chat);
    const refund = record(message.refunded_payment);
    const invoicePayload = boundedPaymentString(refund?.invoice_payload, 128);
    const telegramPaymentChargeId = boundedPaymentString(refund?.telegram_payment_charge_id, 256);
    if (hasPayment || !chat || chat.type !== "private" || !Number.isSafeInteger(chat.id) || (chat.id as number) <= 0 ||
        refund?.currency !== "XTR" || !invoicePayload || !telegramPaymentChargeId) return ignored;
    return { kind: "refunded_payment", event: { chatId: chat.id as number, invoicePayload, telegramPaymentChargeId } };
  }
  const chat = record(message.chat);
  const from = record(message.from);
  const payment = record(message.successful_payment);
  if (!chat || chat.type !== "private" || !Number.isSafeInteger(chat.id) || (chat.id as number) <= 0
    || !from || from.is_bot !== false || from.id !== chat.id
    || !Number.isSafeInteger(message.message_id) || (message.message_id as number) <= 0 || !payment) return ignored;
  const currency = boundedPaymentString(payment.currency, 16);
  const invoicePayload = boundedPaymentString(payment.invoice_payload, 128);
  const telegramPaymentChargeId = boundedPaymentString(payment.telegram_payment_charge_id, 256);
  if (!currency || !invoicePayload || !telegramPaymentChargeId || !Number.isSafeInteger(payment.total_amount) || (payment.total_amount as number) <= 0) return ignored;
  if (payment.provider_payment_charge_id !== undefined && payment.provider_payment_charge_id !== "" && !boundedPaymentString(payment.provider_payment_charge_id, 256)) return ignored;
  // Recurring/physical-goods fields are not part of this one-off support flow.
  if (payment.is_recurring === true || payment.is_first_recurring === true || payment.subscription_expiration_date !== undefined || payment.shipping_option_id !== undefined || payment.order_info !== undefined) return ignored;
  return { kind: "successful_payment", event: {
    chatId: chat.id as number, userId: from.id as number, currency,
    totalAmount: payment.total_amount as number, invoicePayload, telegramPaymentChargeId,
    ...(typeof payment.provider_payment_charge_id === "string" ? { providerPaymentChargeId: payment.provider_payment_charge_id } : {}),
  } };
}
