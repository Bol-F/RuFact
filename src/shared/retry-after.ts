const MAX_RETRY_AFTER_SECONDS = 86_400;
/** The limits of a minute let a visitor in again soon. Longer waits are those of a day, and of five minutes in the chat. */
const SHORT_WAIT_SECONDS = 120;

/** Reads delta-seconds or an HTTP date; anything else is ignored. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/u.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds) && seconds <= MAX_RETRY_AFTER_SECONDS ? seconds : null;
  }
  const date = Date.parse(trimmed);
  if (!Number.isFinite(date)) return null;
  const seconds = Math.ceil((date - now) / 1000);
  return seconds >= 0 && seconds <= MAX_RETRY_AFTER_SECONDS ? seconds : null;
}

/** When a long wait ends, on the visitor's own clock: "05:00". Null when the wait is short or unknown. */
export function endOfLongWait(seconds: number | null, from = Date.now()): string | null {
  if (!seconds || seconds <= SHORT_WAIT_SECONDS) return null;
  // To the nearest minute: on a clock a second behind, the day would otherwise end at 04:59, when it is still used up.
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(from + seconds * 1000 + 30_000);
}
