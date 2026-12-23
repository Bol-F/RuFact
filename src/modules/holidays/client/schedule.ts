import { holidayOn, msUntilNextTashkentDay, parseSchedule, tashkentDay, type PublicHoliday } from "../domain/holiday.ts";

let shown: PublicHoliday | null = null;
let started = false;
const listeners = new Set<() => void>();

export const holidayNow = () => shown;
export const noHoliday = () => null;

async function refresh() {
  let next: PublicHoliday | null = null;
  try {
    // "no-cache" asks the server whether the browser's copy is still right; an old copy would show yesterday's holiday.
    const response = await fetch("/holidays.json", { credentials: "omit", cache: "no-cache", priority: "low" });
    if (response.ok) next = holidayOn(parseSchedule(await response.json()), tashkentDay(Date.now()));
  } catch { /* No answer means no decoration. */ }
  shown = next;
  for (const listener of listeners) listener();
  // A page left open changes its decoration at midnight in Tashkent, a few seconds late so that both clocks agree.
  window.setTimeout(refresh, msUntilNextTashkentDay(Date.now()) + 5_000);
}

/** Asks once per page load, and only when the browser has nothing better to do. */
export function subscribeHoliday(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    if (window.requestIdleCallback) window.requestIdleCallback(() => void refresh(), { timeout: 3_000 });
    else window.setTimeout(refresh, 1_500);
  }
  return () => { listeners.delete(listener); };
}
