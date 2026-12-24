import type { HistoryKind } from "../domain/history-payload.ts";
import { CHAT_ID_KEY, CHAT_SESSION_KEY } from "#src/modules/chat/domain/chat-session.ts";
import { CHECK_DRAFT_KEY } from "#src/modules/verification/client/check-draft.ts";

/** Drops the tab's conversation, so earlier turns are never uploaded after a change of account or consent. */
export function forgetTabChat() {
  try { for (const key of [CHAT_SESSION_KEY, CHAT_ID_KEY, CHECK_DRAFT_KEY]) sessionStorage.removeItem(key); } catch { /* Nothing was stored. */ }
}

// The browser remembers only whether to send anything. The server still decides what it stores.
const FLAG = "rufact.cloud-history";
/** The day on which the server took no more. Its days are UTC days. */
const FULL = "rufact.cloud-history-full";
const today = () => new Date().toISOString().slice(0, 10);

const SIGNED_IN = "rufact.signed-in";

/** A display hint for the header (the avatar code); the server cookie is what actually signs someone in. */
export function signedInCode(): string | null {
  try { return localStorage.getItem(SIGNED_IN); } catch { return null; }
}

export const signedInHere = () => signedInCode() !== null;

export function setSignedInHint(on: boolean, avatar = "") {
  try { if (on) localStorage.setItem(SIGNED_IN, avatar || localStorage.getItem(SIGNED_IN) || "1"); else localStorage.removeItem(SIGNED_IN); } catch { /* Optional storage. */ }
  window.dispatchEvent(new Event(SIGNED_IN));
}

export function subscribeSignedIn(onChange: () => void): () => void {
  window.addEventListener(SIGNED_IN, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SIGNED_IN, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * What stands for "on" is new each time saving begins, so that a page can tell whether it is still the same account that it
 * asked a question for. Null while nothing is saved.
 */
export function savingMark(): string | null {
  try { return localStorage.getItem(FLAG); } catch { return null; }
}

export const cloudHistoryOn = () => savingMark() !== null;

export function setCloudHistoryFlag(on: boolean) {
  try {
    if (on) { if (!localStorage.getItem(FLAG)) localStorage.setItem(FLAG, crypto.randomUUID()); }
    else for (const key of [FLAG, FULL]) localStorage.removeItem(key);
  } catch { /* Without storage nothing is saved to the account from this browser. */ }
  window.dispatchEvent(new Event(FLAG));
}

function setFull(full: boolean) {
  try {
    if (full) localStorage.setItem(FULL, today());
    else localStorage.removeItem(FULL);
  } catch { /* As above. */ }
  window.dispatchEvent(new Event(FLAG));
}

/** What a page may promise: the next text is saved, today's saves are used up, or nothing is saved at all. */
export function cloudHistoryState(): "on" | "full" | "off" {
  if (!cloudHistoryOn()) return "off";
  return localStorage.getItem(FULL) === today() ? "full" : "on";
}

export function subscribeCloudHistory(onChange: () => void): () => void {
  window.addEventListener(FLAG, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(FLAG, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The answers after which this browser stops sending: signed out, switched off, not agreed, no room. */
const STOPS = [401, 409, 428, 507];

/**
 * Sends one finished check, or the newest question and answer of a conversation. `mark` is what `savingMark` said when the
 * question went out: whoever signs in while an answer is under way must not find it in their account. A failure must never
 * disturb the check or chat itself.
 */
export function saveToAccount(mark: string | null, kind: HistoryKind, id: string, data: unknown) {
  if (mark === null || mark !== savingMark()) return;
  void fetch("/api/history", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "save", kind, id, data }),
  }).then(response => {
    if (STOPS.includes(response.status)) setCloudHistoryFlag(false);
    else if (response.ok || response.status === 429) setFull(!response.ok);
  }).catch(() => undefined);
}
