import "server-only";
import { generateText } from "ai";
import { createGoogle } from "@ai-sdk/google";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { ChatMessage, ChatReply } from "../domain/chat.ts";
import { requestAiChat } from "../application/chat-reply.ts";
import { BACKUP_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { configuredModel, isGeminiConfigured } from "#src/modules/verification/server/assessment.ts";
import { createAbortScope } from "#src/platform/http/abort-scope.ts";
import { localChatReply, type ChatSurface } from "../application/local-reply.ts";
import { parseChatMessages } from "../domain/chat.ts";

const TOTAL_MS = 25_000;
/** Leaves time for the second model when the first one hangs. */
const FIRST_MODEL_MS = 12_000;

/** The request carries the key, so it goes to the address it was written for and nowhere else. */
const keyedFetch: typeof fetch = (input, init) => fetch(input, { ...init, redirect: "error" });

export async function getAiChatReply(messages: ChatMessage[], locale: AppLocale, signal?: AbortSignal, surface: ChatSurface = "web"): Promise<ChatReply> {
  if (!parseChatMessages(messages)) return { status: "unavailable", reason: "provider-unavailable" };
  const local = localChatReply(messages, locale, surface);
  if (local) return local;
  if (!isGeminiConfigured()) return { status: "unavailable", reason: "not-configured" };
  const scope = createAbortScope(signal, TOTAL_MS);
  try {
    const google = createGoogle({ apiKey: process.env.GEMINI_API_KEY!.trim(), fetch: keyedFetch });
    const ask = async (model: string, instructions: string, history: ChatMessage[], abortSignal: AbortSignal) =>
      (await generateText({ model: google(model), instructions, messages: history, maxOutputTokens: 1200, maxRetries: 0, abortSignal })).text;
    return await requestAiChat(messages, locale, {
      // The backup model goes first here, so that chatting does not use up the main model's daily requests for checks.
      generate: async (instructions, history) => {
        try {
          return await ask(BACKUP_GEMINI_MODEL, instructions, history, AbortSignal.any([scope.signal, AbortSignal.timeout(FIRST_MODEL_MS)]));
        } catch (error) {
          if (scope.signal.aborted) throw error;
          return ask(configuredModel(), instructions, history, scope.signal);
        }
      },
    }, surface);
  } finally { scope.cleanup(); }
}
