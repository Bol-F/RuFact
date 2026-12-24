/** Requests to the Telegram Bot API. The token is part of the address, so errors never repeat the address. */
export async function sendTyping(botToken: string, chatId: number) {
  await fetch(`https://api.telegram.org/bot${botToken}/sendChatAction`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, action: "typing" }),
    signal: AbortSignal.timeout(2000), cache: "no-store",
  });
}

/** Throws unless Telegram confirms the delivery, so the webhook is asked again. */
export async function sendMessage(botToken: string, body: Record<string, unknown>) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  // The person has blocked the bot. No later delivery can succeed, so Telegram must not bring the message again.
  if (response.status === 403) return;
  if (!response.ok) throw new Error("Telegram delivery failed");
  const result = await response.json() as { ok?: boolean };
  if (result.ok !== true) throw new Error("Telegram delivery failed");
}
