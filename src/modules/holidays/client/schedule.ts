import { holidayOn, msUntilNextTashkentDay, parseSchedule, tashkentDay, type PublicHoliday } from "../domain/holiday.ts";

/** The last list that arrived. It looks two weeks ahead, so a holiday can begin and end without another answer. */
let known: PublicHoliday[] = [];
let shown: PublicHoliday | null = null;
let started = false;
/** Goes up with every request and every change, so that a late answer cannot undo something newer. */
let turn = 0;
const listeners = new Set<() => void>();

export const holidayNow = () => shown;
export const noHoliday = () => null;

function show() {
  shown = holidayOn(known, tashkentDay(Date.now()));
  for (const listener of listeners) listener();
}

/** After a change the panel already has the new list, drafts included, so the admin sees it on the site without a reload. */
export function setSchedule(list: (PublicHoliday & { on?: boolean })[]) {
  turn += 1;
  known = list;
  show();
}

async function refresh() {
  show();
  const own = turn += 1;
  try {
    // "no-cache" asks the server whether the browser's copy is still right; an old copy would show yesterday's holiday.
    const response = await fetch("/holidays.json", { credentials: "omit", cache: "no-cache", priority: "low" });
    const list = response.ok ? parseSchedule(await response.json()) : known;
    if (own === turn) known = list;
  } catch { /* No answer: what is known stays. */ }
  show();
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
