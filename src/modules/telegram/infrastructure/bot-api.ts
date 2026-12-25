/** Requests to the Telegram Bot API. The token is part of the address, so errors never repeat the address. */
export async function sendTyping(botToken: string, chatId: number) {
  await fetch(`https://api.telegram.org/bot${botToken}/sendChatAction`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, action: "typing" }),
    signal: AbortSignal.timeout(2000), cache: "no-store", redirect: "error",
  });
}

/** First name and @username of somebody who has used the bot, as Telegram knows them now. Null without an answer. */
export async function privateChatName(botToken: string, userId: number): Promise<{ first_name?: unknown; username?: unknown } | null> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/getChat`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: userId }),
      signal: AbortSignal.timeout(3000), cache: "no-store", redirect: "error",
    });
    const { ok, result } = await response.json() as { ok?: boolean; result?: { id?: unknown; first_name?: unknown; username?: unknown } };
    return ok === true && result?.id === userId ? result : null;
  } catch { return null; }
}

/** Throws unless Telegram confirms the delivery, so the webhook is asked again. */
export async function sendMessage(botToken: string, body: Record<string, unknown>) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  // The person has blocked the bot. No later delivery can succeed, so Telegram must not bring the message again.
  if (response.status === 403) return;
  if (!response.ok) throw new Error("Telegram delivery failed");
  const result = await response.json() as { ok?: boolean };
  if (result.ok !== true) throw new Error("Telegram delivery failed");
}
