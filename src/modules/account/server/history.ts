import "server-only";

import { createHistoryService } from "../application/history-service.ts";
import { createRedisHistoryStore } from "../infrastructure/history-store.ts";
import { keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { telegramBotId } from "#src/shared/telegram-identity.ts";
import { redisCredentials } from "../../../../lib/server/rate-limit.ts";
import { sessionSecret } from "./session.ts";

/** Public bot name for the Telegram Login Widget, or null when it is missing or malformed. */
export function loginBotUsername(env: NodeJS.ProcessEnv = process.env) {
  const value = env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/u, "");
  return value && /^[A-Za-z][A-Za-z0-9_]{4,31}$/u.test(value) ? value : null;
}

export function historyAvailable(env: NodeJS.ProcessEnv = process.env) {
  return env.HISTORY_ENABLED === "true" && Boolean(sessionSecret(env)) && Boolean(loginBotUsername(env)) &&
    Boolean(telegramBotId(env.TELEGRAM_BOT_TOKEN?.trim() ?? "")) && Boolean(redisCredentials(env));
}

function storedHistory() {
  const redis = sharedRedis();
  const secret = sessionSecret();
  return redis && secret ? createHistoryService({ store: createRedisHistoryStore(redis, keyNamespace()), secret, now: Date.now }) : null;
}

export const historyService = () => historyAvailable() ? storedHistory() : null;

/** Deletes the texts and the avatar of an account, also while the history is switched off for the whole site. */
export async function forgetHistory(userId: number) { await storedHistory()?.forget(userId); }

/** Deletes only the texts. */
export async function forgetTexts(userId: number) { await storedHistory()?.clear(userId); }
