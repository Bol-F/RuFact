import { NextResponse } from "next/server";
import { parseTelegramPaymentUpdate, parseTelegramUpdate, verifyTelegramSecret } from "#src/modules/telegram/application/updates.ts";
import { processTelegramMessage, processTelegramPayment, telegramForwardPolicy } from "#src/modules/telegram/server/telegram.ts";

export const runtime = "nodejs";
export const maxDuration = 60;
/**
 * Telegram writes every letter outside ASCII as \uXXXX, so a long Cyrillic post takes six bytes a letter. Its server keeps no
 * update over 524,288 bytes, so no real message is refused here. The numbers and their sources: docs/TELEGRAM.md.
 */
const MAX_BODY_BYTES = 600_000;
const headers = { "Cache-Control": "private, no-store" };

/** Status 200 on purpose: after any other one Telegram repeats the update for a day and holds back what the person writes next. */
function skipTooLarge() {
  console.error("A Telegram update was too large and was skipped.");
  return NextResponse.json({ error: "Update too large" }, { headers });
}

export async function POST(request: Request) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!botToken || !secret) return NextResponse.json({ error: "Bot is not configured" }, { status: 503, headers });
  if (!verifyTelegramSecret(request.headers.get("x-telegram-bot-api-secret-token"), secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  }
  if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Expected JSON" }, { status: 415, headers });
  }
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    return skipTooLarge();
  }
  let update: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Empty body");
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        return skipTooLarge();
      }
      chunks.push(value);
    }
    update = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400, headers });
  }
  try {
    const payment = parseTelegramPaymentUpdate(update);
    if (payment) {
      // Pre-checkout has a 10-second Telegram deadline. Payment handlers also
      // remain active when new support or ordinary AI requests are disabled.
      await processTelegramPayment(payment);
      return NextResponse.json({ ok: true }, { headers });
    }
    const message = parseTelegramUpdate(update, telegramForwardPolicy());
    if (!message) return NextResponse.json({ ok: true }, { headers });
    const status = await processTelegramMessage(message, botToken);
    // Retry active deliveries instead of acknowledging work that has not finished.
    return NextResponse.json({ ok: status !== "busy" }, { status: status === "busy" ? 503 : 200, headers });
  } catch {
    // No token, input text, Redis credentials or provider response goes into logs.
    return NextResponse.json({ error: "Delivery temporarily unavailable" }, { status: 503, headers });
  }
}
