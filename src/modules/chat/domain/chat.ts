import type { GeminiSource } from "#src/modules/verification/domain/source-review.ts";

export interface ChatMessage { role: "user" | "assistant"; content: string }
/** Pages the helper may point to. The model names an id; the address always comes from this list. */
export const CHAT_PAGES = {
  check: "/#analyzer", how: "/model", faq: "/#questions", plans: "/plans", support: "/support", settings: "/profile", account: "/account", api: "/api-docs", privacy: "/privacy",
} as const;
export type ChatPage = keyof typeof CHAT_PAGES;
/** `toCheck` marks a question about a fact: the helper does not answer it, the check does. */
export type ChatReply = { status: "complete"; text: string; sources: GeminiSource[]; pages?: ChatPage[]; toCheck?: true } | { status: "unavailable"; reason: "not-configured" | "limited" | "provider-unavailable" };
export const CHAT_MESSAGE_LIMIT = 2000;
export const CHAT_HISTORY_LIMIT = 7;

// Clients never control system instructions, tool calls or provider settings.
export function parseChatMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || !value.length || value.length > CHAT_HISTORY_LIMIT || value.length % 2 === 0) return null;
  const messages: ChatMessage[] = [];
  let length = 0;
  for (const [index, item] of value.entries()) {
    if (!item || typeof item !== "object" || item.role !== (index % 2 ? "assistant" : "user") || typeof item.content !== "string") return null;
    const content = item.content.trim();
    if (!content || content.length > CHAT_MESSAGE_LIMIT) return null;
    length += content.length;
    messages.push({ role: item.role, content });
  }
  return length <= 10_000 ? messages : null;
}

export function safeChatSources(sources: GeminiSource[]) {
  return sources.filter(source => {
    try { const url = new URL(source.url); return url.protocol === "https:" && !url.username && !url.password && url.href.length <= 450; } catch { return false; }
  }).slice(0, 4).map(({ id, title, url }) => ({ id, title: title.slice(0, 100), url }));
}

export function safeChatPages(value: unknown): ChatPage[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value)].filter((page): page is ChatPage => typeof page === "string" && Object.hasOwn(CHAT_PAGES, page)).slice(0, 3);
}

export function recentChatMessages(messages: ChatMessage[]) {
  // Keep complete user/assistant pairs plus the current question, under the total cap.
  let recent = messages.slice(-CHAT_HISTORY_LIMIT);
  while (recent.length > 1 && recent.reduce((sum, message) => sum + message.content.length, 0) > 10_000) recent = recent.slice(2);
  return recent;
}
