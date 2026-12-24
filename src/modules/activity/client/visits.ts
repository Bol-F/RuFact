import { savedLocale } from "#src/shared/client/saved-locale.ts";
import { NOTICE_VERSION, VISIT_GAP_MS } from "../domain/activity.ts";
import { VISITS_COOKIE } from "../domain/visits-cookie.ts";

const LAST_PAGE = "rufact.last-page";
/** Set until the server has the visit. The first page may be left before its request goes out. */
const DUE = "rufact.visit-due";
const REFUSED = "rufact.visits-refused";

/** The server sets this cookie when somebody agrees in this browser. Without it no visit is ever sent. */
export const recordsHere = () => document.cookie.split(";").some(part => part.trim() === `${VISITS_COOKIE}=${NOTICE_VERSION}`);

/** Stops at once, even when the server cannot be reached. */
export function forgetVisits() {
  document.cookie = `${VISITS_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  try { localStorage.removeItem(LAST_PAGE); localStorage.removeItem(DUE); } catch { /* Nothing was stored. */ }
}

/** The next page sends a visit, because a new sign-in has none yet. */
export function visitDue() {
  try { localStorage.setItem(DUE, "1"); } catch { /* The next visit shows it. */ }
}

/** "No" is kept in this browser only, so that the question is not asked again. A new notice asks once more. */
export function refusedHere() {
  try { return localStorage.getItem(REFUSED) === String(NOTICE_VERSION); } catch { return false; }
}

export function setRefusedHere(refused: boolean) {
  try { if (refused) localStorage.setItem(REFUSED, String(NOTICE_VERSION)); else localStorage.removeItem(REFUSED); } catch { /* Asked again next time. */ }
}

/** What the browser does not send by itself: only Android names the phone, and only when asked. */
export async function visitDetails(page: string) {
  const { userAgentData } = navigator as Navigator & { userAgentData?: { mobile?: boolean; getHighEntropyValues(hints: string[]): Promise<{ model?: string }> } };
  const model = userAgentData?.mobile ? await userAgentData.getHighEntropyValues(["model"]).then(values => values.model, () => undefined) : undefined;
  return { page, locale: savedLocale(), ...(model && { model }) };
}

/** The next page may open before the first one's visit has been answered. */
let sending = false;

async function sendVisit(page: string) {
  try {
    const response = await fetch("/api/visit", {
      method: "POST", credentials: "same-origin", cache: "no-store", priority: "low", keepalive: true,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(await visitDetails(page)),
    });
    if (response.ok) localStorage.removeItem(DUE);
    else if (response.status === 401 || response.status === 409) forgetVisits();
  } catch { /* Offline: the next page tries again. */ }
  sending = false;
}

/** Called for every opened page. Only the first one after half an hour without any is a visit. */
export function pageOpened(page: string) {
  if (!recordsHere()) return;
  const now = Date.now();
  let last = 0, due = false;
  try {
    last = Number(localStorage.getItem(LAST_PAGE));
    due = localStorage.getItem(DUE) !== null;
    localStorage.setItem(LAST_PAGE, String(now));
  } catch { /* The server also knows when the last visit was. */ }
  if (!due && last <= now && now - last < VISIT_GAP_MS) return;
  if (sending) return;
  sending = true;
  visitDue();
  // Never in the way of the page itself.
  if (window.requestIdleCallback) window.requestIdleCallback(() => void sendVisit(page), { timeout: 5_000 });
  else window.setTimeout(() => void sendVisit(page), 1_500);
}
