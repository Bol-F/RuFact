import { safeChatPages, safeChatSources } from "../../../../lib/chat.ts";
import { CHAT_ID_KEY, CHAT_SESSION_KEY, parseChatSession, serializeChatSession, VISIBLE_TURN_LIMIT, type ChatTurn } from "../../../../lib/chat-session.ts";
import { CHECK_DRAFT_KEY } from "../../../../lib/check-draft.ts";

/** Account history: the shapes and limits shared by the browser and the server. */
export const HISTORY_RETENTION_SECONDS = 30 * 24 * 60 * 60;
export const HISTORY_MAX = { check: 20, chat: 5 } as const;
export const HISTORY_MAX_CHECK_CHARS = 5_000;
export const HISTORY_MAX_CHAT_CHARS = 20_000;
export type HistoryKind = keyof typeof HISTORY_MAX;

export interface CloudCheck { id: string; at: number; text: string }
export interface CloudChat { id: string; at: number; turns: ChatTurn[] }
export interface CloudHistory {
  available: boolean;
  signedIn: boolean;
  /** This account's picture, see src/modules/account/domain/avatar.ts. */
  avatar?: string;
  enabled: boolean;
  checks: CloudCheck[];
  chats: CloudChat[];
}

export const isHistoryKind = (value: unknown): value is HistoryKind => value === "check" || value === "chat";
export const isHistoryId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9-]{8,64}$/u.test(value);

/** Returns the canonical text to store for an item, or null when it is not acceptable. */
export function historyPayload(kind: HistoryKind, data: unknown): string | null {
  if (kind === "check") {
    const text = typeof data === "string" ? data.trim() : "";
    return text && text.length <= HISTORY_MAX_CHECK_CHARS ? text : null;
  }
  if (!Array.isArray(data)) return null;
  const turns = parseChatSession(JSON.stringify({ version: 2, turns: data }));
  if (!turns.length || turns.length !== data.length) return null;
  const serialized = serializeChatSession(turns);
  return serialized.length <= HISTORY_MAX_CHAT_CHARS ? serialized : null;
}

/** The newest turns of a conversation that fit the size limit. */
export function fitChatTurns(turns: ChatTurn[]): ChatTurn[] {
  let kept: ChatTurn[] = turns.filter(turn => turn.reply).map(({ question, reply }) => {
    const pages = safeChatPages(reply!.pages);
    return { question, reply: {
      status: "complete" as const, text: reply!.text, sources: safeChatSources(reply!.sources),
      ...(pages.length ? { pages } : {}), ...(reply!.toCheck ? { toCheck: true as const } : {}),
    } };
  }).slice(-VISIBLE_TURN_LIMIT);
  while (kept.length && serializeChatSession(kept).length > HISTORY_MAX_CHAT_CHARS) kept = kept.slice(1);
  return kept;
}

/** Drops the tab's conversation, so earlier turns are never uploaded after a change of account or consent. */
export function forgetTabChat() {
  try { for (const key of [CHAT_SESSION_KEY, CHAT_ID_KEY, CHECK_DRAFT_KEY]) sessionStorage.removeItem(key); } catch { /* Nothing was stored. */ }
}

// The browser remembers only whether to send anything. The server still decides what it stores.
const FLAG = "rufact.cloud-history";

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

export function cloudHistoryOn() {
  try { return localStorage.getItem(FLAG) === "1"; } catch { return false; }
}

export function setCloudHistoryFlag(on: boolean) {
  try {
    if (on) localStorage.setItem(FLAG, "1");
    else localStorage.removeItem(FLAG);
  } catch { /* Without storage nothing is saved to the account from this browser. */ }
}

/** Sends one finished check or conversation; a failure must never disturb the check or chat itself. */
export function saveToAccount(kind: HistoryKind, id: string, data: unknown) {
  if (!cloudHistoryOn()) return;
  void fetch("/api/history", {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "save", kind, id, data }),
  }).then(response => {
    if (response.status === 401 || response.status === 409) setCloudHistoryFlag(false);
  }).catch(() => undefined);
}
