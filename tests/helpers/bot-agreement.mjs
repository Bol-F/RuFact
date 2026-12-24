import { createHmac } from "node:crypto";
import { AGREEMENT_VERSION } from "#src/modules/privacy/domain/agreement.ts";
import { conversationKeys } from "#src/modules/telegram/application/conversation-keys.ts";
import { identityKeyPrefix } from "#src/platform/redis.ts";

/** Puts into the made-up database what the bot remembers of somebody who pressed "I agree". It costs no command. */
export function agreeInBot(database, person) {
  const name = createHmac("sha256", process.env.RATE_LIMIT_HASH_SECRET).update(String(person)).digest("hex");
  database.data.set(identityKeyPrefix("telegram", process.env.TELEGRAM_BOT_TOKEN) + conversationKeys(name).agreed, { value: AGREEMENT_VERSION, until: Infinity });
}
