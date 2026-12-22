export function isTelegramUserId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 2 ** 52;
}

/** The non-secret numeric bot identity is stable when BotFather rotates its API token. */
export function telegramBotId(token: unknown): string | null {
  if (typeof token !== "string") return null;
  const match = /^([1-9]\d{4,15}):[A-Za-z0-9_-]{20,100}$/u.exec(token);
  return match && isTelegramUserId(Number(match[1])) ? match[1] : null;
}
