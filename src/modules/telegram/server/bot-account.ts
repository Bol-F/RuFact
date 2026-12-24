import "server-only";

import { createHmac } from "node:crypto";
import type { Person } from "#src/modules/activity/domain/activity.ts";
import { plainName } from "#src/shared/plain-name.ts";
import { conversationKeys } from "../application/conversation-keys.ts";
import { privateChatName } from "../infrastructure/bot-api.ts";
import { createTelegramStore } from "../infrastructure/store.ts";

// Apart from telegram.ts, which brings the whole checking engine along: the account page needs only this.

/** Names a person in the bot's own records and limits, by a keyed hash. */
export const botUserKey = (id: number) => createHmac("sha256", process.env.RATE_LIMIT_HASH_SECRET?.trim() || "local-telegram-development").update(String(id)).digest("hex");

/** Deletes what the bot remembers about a person: the language, the chat, its mode and the agreement. */
export async function forgetBotSettings(userId: number) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (botToken) await createTelegramStore(botToken).removeMany(Object.values(conversationKeys(botUserKey(userId))));
}

/** The bot asks for the agreement again. The language and the chat stay. */
export async function forgetBotAgreement(userId: number) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (botToken) await createTelegramStore(botToken).remove(conversationKeys(botUserKey(userId)).agreed);
}

/** The first name and @username from Telegram, or only the ID when Telegram does not answer. */
export async function telegramPerson(userId: number): Promise<Person> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const found = botToken ? await privateChatName(botToken, userId) : null;
  const name = plainName(found?.first_name, 64), username = plainName(found?.username, 32);
  return { id: userId, ...(name && { name }), ...(username && { username }) };
}
