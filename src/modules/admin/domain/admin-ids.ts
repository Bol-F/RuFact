import { isTelegramUserId } from "#src/shared/telegram-identity.ts";

const MAX_ADMINS = 10;

/**
 * Who may open the admin panel: numeric Telegram IDs from a comma-separated server setting. A username would not do,
 * because it can pass to somebody else. One malformed entry empties the whole list, so a slip never lets a stranger in.
 */
export function parseAdminIds(setting: string | undefined): ReadonlySet<number> {
  const entries = (setting ?? "").split(",").map(entry => entry.trim()).filter(Boolean);
  const valid = entries.length <= MAX_ADMINS && entries.every(entry => /^[1-9]\d{0,15}$/u.test(entry) && isTelegramUserId(Number(entry)));
  return new Set(valid ? entries.map(Number) : []);
}
