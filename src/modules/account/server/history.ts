import "server-only";

import { createHistoryService } from "../application/history-service.ts";
import { createRedisHistoryStore } from "../infrastructure/history-store.ts";
import { planNamespace, planRedis } from "#src/modules/billing/server/plans.ts";
import { redisCredentials } from "../../../../lib/server/rate-limit.ts";
import { readCookie, readSession, sessionSecret, SESSION_COOKIE } from "./session.ts";
import { supportBotId } from "#src/modules/billing/application/support-service.ts";

/** Public bot name for the Telegram Login Widget, or null when it is missing or malformed. */
export function loginBotUsername(env: NodeJS.ProcessEnv = process.env) {
  const value = env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/u, "");
  return value && /^[A-Za-z][A-Za-z0-9_]{4,31}$/u.test(value) ? value : null;
}

export function historyAvailable(env: NodeJS.ProcessEnv = process.env) {
  return env.HISTORY_ENABLED === "true" && Boolean(sessionSecret(env)) && Boolean(loginBotUsername(env)) &&
    Boolean(supportBotId(env.TELEGRAM_BOT_TOKEN?.trim() ?? "")) && Boolean(redisCredentials(env));
}

export function historyService() {
  const redis = planRedis();
  const secret = sessionSecret();
  if (!historyAvailable() || !redis || !secret) return null;
  return createHistoryService({ store: createRedisHistoryStore(redis, `${planNamespace().namespace}:history:`), secret, now: Date.now });
}

export function signedInUser(request: Request) {
  return readSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE), Date.now(), sessionSecret());
}
