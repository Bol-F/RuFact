import { safeChatPages, safeChatSources } from "#src/modules/chat/domain/chat.ts";
import { parseChatSession, serializeChatSession, VISIBLE_TURN_LIMIT, type ChatTurn } from "#src/modules/chat/domain/chat-session.ts";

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
  /** The person's own numeric Telegram ID, shown only to them. */
  id?: number;
  /** Set for the site's admin only: the account page then links to the panel, which checks again by itself. */
  admin?: true;
  /** This account's picture, see src/modules/account/domain/avatar.ts. */
  avatar?: string;
  /**
   * Whether checks and chats are saved. "full": there is no room for the history of one more person. "agree": the account has not
   * agreed to the current privacy policy, so nothing new is saved.
   */
  saving: "on" | "off" | "full" | "agree";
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
