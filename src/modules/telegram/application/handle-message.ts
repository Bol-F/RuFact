import { conversationKeys } from "./conversation-keys.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { GeminiAssessment } from "#src/modules/verification/infrastructure/gemini-judge.ts";
import { botCopy } from "../copy/bot-copy.ts";
import { escapeTelegramHtml, isTelegramLoginRequest, telegramAgreementCopy, telegramButtonCommand, telegramLoginCopy, telegramNotice, telegramSupportCopy, telegramUi } from "../copy/telegram-ui.ts";
import { AGREEMENT_SECONDS, AGREEMENT_VERSION } from "#src/modules/privacy/domain/agreement.ts";
import { parseChatMessages, recentChatMessages, type ChatMessage, type ChatReply } from "#src/modules/chat/domain/chat.ts";
import { localChatReply } from "#src/modules/chat/application/local-reply.ts";
import { arithmeticCopy, evaluateArithmeticClaim } from "#src/modules/verification/domain/arithmetic.ts";
import { isStarsAmount } from "#src/modules/billing/domain/support.ts";
import { formatTelegramAssessment, formatTelegramCalculation, formatTelegramChat, SITE_URL } from "./format.ts";
import type { TelegramMessage, TelegramPaymentUpdate, TelegramPreCheckoutEvent, TelegramRefundedPaymentEvent, TelegramSuccessfulPaymentEvent } from "./updates.ts";

export interface TelegramStore {
  get(key: string): Promise<string | null>;
  getMany(keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string, ttl?: number): Promise<void>;
  setMany(entries: { key: string; value: string; ttl?: number }[]): Promise<void>;
  /** Stores the value only while the other key still holds what it should, in one step. */
  setWhile(condition: { key: string; value: string }, key: string, value: string, ttl: number): Promise<void>;
  remove(key: string): Promise<void>;
  removeMany(keys: string[]): Promise<void>;
  claim(key: string, token: string, ttl: number): Promise<boolean>;
  release(key: string, token: string): Promise<void>;
}

/** "told": the day of the sender is used up, and the bot has said so less than a minute ago. */
export type DayOfMessages = "open" | "used-up" | "told";

export interface TelegramDependencies {
  store: TelegramStore;
  userKey: (chatId: number) => string;
  lockToken: () => string;
  /**
   * Counts a message in the day of its sender. Unless it is "open", nothing else may ask the database for this message.
   * `deletes` marks one that only deletes what the bot remembers about the sender.
   */
  today?: (identifier: string, deletes: boolean) => Promise<DayOfMessages>;
  limit: (identifier: string, internet: boolean) => Promise<{ allowed: boolean; configured: boolean }>;
  /** The chat makes no web search, so it has limits of its own. Without them it counts as a check. */
  chatLimit?: (identifier: string) => Promise<{ allowed: boolean; configured: boolean }>;
  assess: (text: string, locale: AppLocale, postedOn?: string) => Promise<GeminiAssessment>;
  /** An answer from an official table alone. It costs no search, so it is asked before a source check is counted. */
  assessFree?: (text: string, locale: AppLocale, postedOn?: string) => Promise<GeminiAssessment | null>;
  /** V5 applies a separate per-user gate at the first paid operation, including optional extraction. */
  chat?: (messages: ChatMessage[], locale: AppLocale) => Promise<ChatReply>;
  typing?: (message: TelegramMessage) => Promise<void>;
  support?: {
    starsEnabled: boolean;
    contactUrl: string | null;
    limit: (identifier: string) => Promise<{ allowed: boolean; configured: boolean }>;
    createInvoice: (input: { amount: number; locale: AppLocale; telegramUserId: number }) => Promise<{ url: string }>;
  };
  /** Without `chatMode` the bot knows neither that nor whether the person agreed, and the keyboard on the screen stays as it is. */
  send: (message: TelegramMessage, text: string, locale: AppLocale, chatMode?: boolean, agreed?: boolean) => Promise<void>;
  /** The person agreed to the privacy policy, so the account starts here too. If it fails, the message is delivered again. */
  agreed?: () => Promise<void>;
  /** The agreement was taken back: nothing new is recorded about the account from then on. Safe to repeat. */
  forgotten?: () => Promise<void>;
  /** Address of the website, for the pages the helper points to. */
  webUrl?: string;
  /** The website has Telegram sign-in switched on. */
  login?: boolean;
  /** Called once for every answered text, never with the text. A repeated delivery does not count again. */
  answered?: (kind: "chat" | "check") => void;
}

function supportContact(locale: AppLocale, contactUrl: string | null | undefined) {
  const copy = telegramSupportCopy[locale];
  if (contactUrl) {
    try {
      const url = new URL(contactUrl);
      if (url.protocol === "https:" && !url.username && !url.password) {
        return `<b>${escapeTelegramHtml(copy.paySupport)}</b>\n\n${escapeTelegramHtml(copy.contact)}\n\n<a href="${escapeTelegramHtml(url.href)}">${escapeTelegramHtml(copy.contactLink)}</a>`;
      }
    } catch { /* Missing or unsafe contact must not become a payment link. */ }
  }
  return `${copy.paySupport}\n\n${copy.noContact}`;
}

async function donationReply(message: TelegramMessage, locale: AppLocale, argument: string | undefined, identifier: string, deps: TelegramDependencies) {
  const copy = telegramSupportCopy[locale];
  const intro = `<b>${escapeTelegramHtml(copy.title)}</b>\n\n${escapeTelegramHtml(copy.description)}`;
  if (!deps.support?.starsEnabled) return `${intro}\n\n${escapeTelegramHtml(copy.disabled)}`;
  if (!argument) return `${intro}\n\n${escapeTelegramHtml(copy.choose)}\n\n/terms · /paysupport`;
  const text = argument.trim();
  const amount = Number(text);
  if (!/^\d{1,5}$/u.test(text) || !isStarsAmount(amount)) return `${intro}\n\n${escapeTelegramHtml(copy.invalid)}`;
  try {
    const limit = await deps.support.limit(identifier);
    if (!limit.configured || !limit.allowed) return `${intro}\n\n${escapeTelegramHtml(limit.configured ? botCopy[locale].limited : copy.unavailable)}`;
    const { url: invoiceUrl } = await deps.support.createInvoice({ amount, locale, telegramUserId: message.chatId });
    const url = new URL(invoiceUrl);
    if (url.protocol !== "https:" || url.hostname !== "t.me" || !url.pathname.startsWith("/$") || url.username || url.password || url.port || url.hash || url.search) throw new Error("Invalid invoice URL");
    return `${intro}\n\n<a href="${escapeTelegramHtml(url.href)}">${escapeTelegramHtml(copy.invoice)} · ${amount} ⭐</a>\n\n${escapeTelegramHtml(copy.pending)}\n\n/terms · /paysupport`;
  } catch {
    // Payment/transport errors may contain a token-bearing URL. Never echo them.
    return `${intro}\n\n${escapeTelegramHtml(copy.unavailable)}`;
  }
}

/** What works before somebody agreed: reading, choosing a language, paying, signing in, and deleting. */
const WITHOUT_AGREEMENT = ["uz", "ru", "en", "language", "privacy", "terms", "paysupport", "donate", "stop", "forget"];

/** What needs no database, so the bot goes on answering it when somebody's day is used up. */
function fixedReply(input: string, command: string | undefined, locale: AppLocale, deps: TelegramDependencies) {
  if (deps.login && isTelegramLoginRequest(input)) return telegramLoginCopy[locale].text;
  if (command === "paysupport") return supportContact(locale, deps.support?.contactUrl);
  if (command === "terms") return `${telegramSupportCopy[locale].terms}\n\n${telegramSupportCopy[locale].termsBody}\n\n${telegramSupportCopy[locale].retention}`;
  if (command === "privacy") return `${botCopy[locale].privacy}\n\n${arithmeticCopy[locale].title}: ${arithmeticCopy[locale].note}\n\n${telegramSupportCopy[locale].retention}\n\n${botCopy[locale].privacyPage} ${new URL("/privacy", deps.webUrl ?? SITE_URL).href}`;
  return null;
}

const asHtml = (reply: string) => reply.startsWith("<b>") ? reply : telegramNotice(reply);

export async function handleTelegramPaymentUpdate(update: TelegramPaymentUpdate, handlers: {
  preCheckout: (event: TelegramPreCheckoutEvent) => Promise<void>;
  successfulPayment: (event: TelegramSuccessfulPaymentEvent) => Promise<void>;
  refundedPayment?: (event: TelegramRefundedPaymentEvent) => Promise<void>;
}) {
  if (update.kind === "refunded_payment") await handlers.refundedPayment?.(update.event);
  if (update.kind === "pre_checkout") await handlers.preCheckout(update.event);
  if (update.kind === "successful_payment") await handlers.successfulPayment(update.event);
}

// A failed delivery is retried by Telegram; completed updates never consume providers again.
export async function handleTelegramMessage(message: TelegramMessage, deps: TelegramDependencies): Promise<"done" | "busy" | "duplicate"> {
  const identifier = deps.userKey(message.chatId);
  const input = telegramButtonCommand(message.text);
  const commandMatch = /^\/(\w+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/.exec(input);
  const command = commandMatch?.[1]?.toLowerCase();
  const day = await deps.today?.(identifier, command === "stop" || command === "forget") ?? "open";
  if (day !== "open") {
    // The language chosen in the bot is in the database, so this is the language of the Telegram app.
    const reply = fixedReply(input, command, message.language, deps) ?? (day === "used-up" ? botCopy[message.language].limitedToday : null);
    // Whoever has blocked the bot cannot get it. Telegram must not deliver the message again and again for that.
    if (reply) await deps.send(message, asHtml(reply), message.language).catch(() => {});
    return "done";
  }
  const updateKey = `update:${message.updateId}`;
  if (await deps.store.get(`${updateKey}:done`)) return "duplicate";
  const token = deps.lockToken();
  if (!await deps.store.claim(`${updateKey}:lock`, token, 90)) return "busy";
  const userLock = `conversation:${identifier}:lock`;
  let ownsUserLock = false;
  try {
    if (await deps.store.get(`${updateKey}:done`)) return "duplicate";
    ownsUserLock = await deps.store.claim(userLock, token, 90);
    if (!ownsUserLock) return "busy";
    const { language: languageKey, history: historyKey, mode: modeKey, agreed: agreedKey } = conversationKeys(identifier);
    // Read a bounded snapshot only after obtaining the conversation lease.
    const [savedMode, saved, cached, cachedFormat, cachedLocale, savedAgreement] = await deps.store.getMany([
      modeKey, languageKey, `${updateKey}:reply`, `${updateKey}:format`, `${updateKey}:locale`, agreedKey,
    ]);
    // The database gives a number back where a number was stored.
    let agreed = String(savedAgreement) === AGREEMENT_VERSION;
    let chatMode = savedMode === "chat";
    // A preference is not conversation content. Keep it until an explicit exit.
    // Preserve the migration from earlier, expiring chat-mode preferences.
    if (chatMode) await deps.store.set(modeKey, "chat");
    let locale: AppLocale = saved === "uz" || saved === "ru" || saved === "en" ? saved : message.language;
    const askToAgree = () => telegramAgreementCopy[locale].ask.replace("{url}", new URL("/privacy", deps.webUrl ?? SITE_URL).href);
    let reply = cached;
    if (!reply) {
      const generalLimit = await deps.limit(identifier, false);
      if (!generalLimit.configured) throw new Error("Telegram protection unavailable");
      if (!generalLimit.allowed && !["stop", "forget", "paysupport", "terms", "privacy"].includes(command ?? "")) {
        reply = botCopy[locale].limited;
      } else {
        const fixed = fixedReply(input, command, locale, deps);
        // Somebody else's words cannot agree for the person who forwards them, nor take their agreement back.
        if (command === "agree" && !message.forwarded) {
          await deps.agreed?.();
          await deps.store.set(agreedKey, AGREEMENT_VERSION, AGREEMENT_SECONDS);
          agreed = true;
          reply = telegramAgreementCopy[locale].done;
        } else if (fixed) {
          reply = fixed;
        } else if (command === "donate") {
          reply = await donationReply(message, locale, commandMatch?.[2], identifier, deps);
        } else if (command === "uz" || command === "ru" || command === "en") {
          locale = command;
          await deps.store.set(languageKey, locale, 30 * 86_400);
          reply = chatMode
            ? `${{ uz: "Javob tili: O‘zbekcha.", ru: "Язык ответа: Русский.", en: "Response language: English." }[locale]}\n\n${telegramUi[locale].typing}`
            : agreed ? botCopy[locale].selected : askToAgree();
        } else if (command === "language") {
          reply = telegramUi[locale].choose;
        } else if (!agreed && !WITHOUT_AGREEMENT.includes(command ?? "")) {
          // The text is not looked at any further, and nothing of it is kept.
          reply = askToAgree();
        } else if (command === "new") {
          await deps.store.remove(historyKey);
          await deps.store.set(modeKey, "chat");
          chatMode = true;
          reply = telegramUi[locale].cleared;
        } else if (command === "chat" && !commandMatch?.[2]) {
          await deps.store.set(modeKey, "chat");
          chatMode = true;
          reply = telegramUi[locale].chatMode;
        } else if (command === "stop") {
          await deps.store.removeMany([modeKey, historyKey]);
          chatMode = false;
          reply = telegramUi[locale].stopped;
        } else if (command === "check" && !commandMatch?.[2]) {
          await deps.store.remove(modeKey);
          chatMode = false;
          reply = telegramUi[locale].checkMode;
        } else if (command === "forget" && !message.forwarded) {
          await deps.forgotten?.();
          await deps.store.removeMany([languageKey, historyKey, modeKey, agreedKey]);
          chatMode = agreed = false;
          reply = `${botCopy[locale].forgotten} ${new URL("/account", deps.webUrl ?? SITE_URL).href}`;
        } else if (command && command !== "check" && command !== "chat") {
          const donate = deps.support?.starsEnabled ? `\n/donate — ${telegramSupportCopy[locale].button}\n/paysupport — ${telegramSupportCopy[locale].paySupport}` : "";
          reply = `${botCopy[locale].welcome}\n\n💬 /chat — AI chat\n🔎 /check — ${telegramUi[locale].check}\n🧹 /new — ${telegramUi[locale].clear}\n⏹ /stop — ${telegramUi[locale].stop}${deps.login ? `\n🔑 /login — ${telegramLoginCopy[locale].button}` : ""}${donate}`;
        } else {
          const text = (command === "check" || command === "chat" ? commandMatch?.[2] ?? "" : message.text).trim();
          if (command === "chat") {
            if (!chatMode) await deps.store.set(modeKey, "chat");
            chatMode = true;
          }
          if (command === "check") {
            await deps.store.remove(modeKey);
            chatMode = false;
          }
          // Forwarding asks "is this true?", so it skips the chat without ending it.
          const asChat = chatMode && !(message.forwarded && !command);
          if (!text) reply = botCopy[locale].unsupported;
          else if (text.length > (asChat ? 2000 : 5000)) reply = asChat ? (locale === "ru" ? "Максимум 2000 символов в AI-чате." : locale === "en" ? "Maximum 2000 characters in AI chat." : "AI chatda ko‘pi bilan 2000 belgi.") : botCopy[locale].tooLong;
          else {
            const local = asChat ? localChatReply([{ role: "user", content: text }], locale, "telegram") : null;
            const calculation = !asChat ? evaluateArithmeticClaim(text) : null;
            const free = !asChat && !calculation ? await deps.assessFree?.(text, locale, message.postedOn).catch(() => null) ?? null : null;
            const limit = local || calculation || free ? { allowed: true, configured: true } : asChat && deps.chatLimit ? await deps.chatLimit(identifier) : await deps.limit(identifier, true);
            if (!limit.configured) throw new Error("Telegram protection unavailable");
            if (!limit.allowed) reply = botCopy[locale].limited;
            else {
              await deps.typing?.(message).catch(() => {});
              if (asChat) {
                let history: ChatMessage[] = [];
                try {
                  const saved = JSON.parse(await deps.store.get(historyKey) || "[]");
                  if (Array.isArray(saved) && saved.length && saved.length <= 6) {
                    const candidate = parseChatMessages(recentChatMessages([...saved, { role: "user", content: text }]));
                    if (candidate) history = candidate.slice(0, -1);
                  }
                } catch { /* Expired or malformed context starts a fresh conversation. */ }
                const messages = recentChatMessages([...history, { role: "user", content: text }]);
                const result = local ?? await deps.chat?.(messages, locale) ?? { status: "unavailable", reason: "not-configured" };
                reply = formatTelegramChat(result, locale, deps.webUrl);
                if (result.status === "complete") {
                  // The person may have deleted the account on the website while the answer was being written.
                  await deps.store.setWhile({ key: agreedKey, value: AGREEMENT_VERSION },
                    historyKey, JSON.stringify([...messages, { role: "assistant", content: result.text.slice(0, 2000) }].slice(-6)), 1800);
                }
              } else if (calculation) reply = formatTelegramCalculation(calculation, locale);
              else if (free) reply = formatTelegramAssessment(free, locale, message.forwardedFrom);
              else {
                const result = await deps.assess(text, locale, message.postedOn);
                reply = formatTelegramAssessment(result, locale, message.forwardedFrom);
              }
              deps.answered?.(asChat ? "chat" : "check");
            }
          }
        }
      }
      reply = asHtml(reply);
      // D2: a delivery retry can reuse the rendered reply for at most 24 hours.
      // A completed update keeps only a text-free deduplication marker for 48 hours.
      await deps.store.setMany([
        { key: `${updateKey}:reply`, value: reply, ttl: 86_400 },
        { key: `${updateKey}:format`, value: "html", ttl: 86_400 },
        { key: `${updateKey}:locale`, value: locale, ttl: 86_400 },
      ]);
    } else {
      if (cachedFormat !== "html") reply = telegramNotice(reply);
      if (cachedLocale === "uz" || cachedLocale === "ru" || cachedLocale === "en") locale = cachedLocale;
    }
    await deps.send(message, reply, locale, chatMode, agreed);
    // Never delete the retry reply before the completion marker is durable.
    await deps.store.set(`${updateKey}:done`, "1", 2 * 86_400);
    await deps.store.removeMany([`${updateKey}:reply`, `${updateKey}:locale`, `${updateKey}:format`]);
    return "done";
  } finally {
    // Both independent, ownership-checked releases must finish even if one fails.
    const released = await Promise.allSettled([
      ...(ownsUserLock ? [deps.store.release(userLock, token)] : []),
      deps.store.release(`${updateKey}:lock`, token),
    ]);
    const failure = released.find(result => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
  }
}
