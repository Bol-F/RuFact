import { telegramBotId } from "#src/shared/telegram-identity.ts";
import { readBoundedText } from "../../../../lib/server/bounded-text.ts";
import { SupportError, type SupportProvider } from "../application/support-service.ts";

/** Telegram's answer when somebody has blocked the bot. */
const BLOCKED = Symbol("blocked");

/** HTTP adapter is injectable so tests never contact Telegram or create real invoices. */
export function createTelegramSupportProvider(botToken: string | null, fetchFn: typeof fetch = fetch): SupportProvider {
  async function call(method: string, body: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (!botToken || !telegramBotId(botToken)) throw new SupportError("unavailable");
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const response = await fetchFn(`https://api.telegram.org/bot${botToken}/${method}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        signal, cache: "no-store", redirect: "error",
      });
      if (method === "sendMessage" && response.status === 403) return BLOCKED;
      if (!response.ok) throw new SupportError("unavailable");
      const data: unknown = JSON.parse(await readBoundedText(response, { maxBytes: 16_384, signal }));
      if (!data || typeof data !== "object" || !("ok" in data) || data.ok !== true || !("result" in data)) throw new SupportError("unavailable");
      return data.result;
    } catch {
      // Never propagate fetch URLs, provider bodies or Redis command arguments into logs.
      throw new SupportError("unavailable");
    }
  }
  return {
    createInvoice: async input => {
      const result = await call("createInvoiceLink", {
        title: input.title, description: input.description, payload: input.payload,
        provider_token: "", currency: "XTR", prices: [{ label: input.title, amount: input.amount }],
        // No subscription, tips, delivery or personal payment credentials are requested.
      }, 5000);
      if (typeof result !== "string") throw new SupportError("unavailable");
      return result;
    },
    answerPreCheckout: async (queryId, approved, errorMessage) => {
      const result = await call("answerPreCheckoutQuery", {
        pre_checkout_query_id: queryId, ok: approved,
        ...(approved ? {} : { error_message: errorMessage }),
      }, 3000);
      if (result !== true) throw new SupportError("unavailable");
    },
    thank: async (chatId, text) => {
      const result = await call("sendMessage", { chat_id: chatId, text, link_preview_options: { is_disabled: true } }, 5000);
      // The payment is already recorded, and no later message can arrive either. As an error Telegram would repeat it all day.
      if (result === BLOCKED) return;
      if (!result || typeof result !== "object" || !("message_id" in result) ||
          !Number.isSafeInteger(result.message_id) || Number(result.message_id) <= 0 || !("chat" in result) ||
          !result.chat || typeof result.chat !== "object" || !("id" in result.chat) || result.chat.id !== chatId) throw new SupportError("unavailable");
    },
  };
}
