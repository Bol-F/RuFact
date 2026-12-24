import { NextResponse } from "next/server";
import { parseChatMessages } from "#src/modules/chat/domain/chat.ts";
import { isAppLocale } from "#src/shared/i18n/i18n.ts";
import { hasAgreed, NOT_AGREED } from "#src/modules/privacy/domain/agreement.ts";
import { limitVisitor } from "#src/modules/account/server/visitor-limits.ts";
import { recordAction } from "#src/modules/activity/server/activity.ts";
import { getAiChatReply } from "#src/modules/chat/server/ai-chat.ts";
import { rateLimitChatRequest, rateLimitHeaders } from "#src/platform/rate-limit.ts";
import { isGeminiConfigured } from "#src/modules/verification/server/assessment.ts";
import { localChatReply } from "#src/modules/chat/application/local-reply.ts";

export const runtime = "nodejs";
export const maxDuration = 40;
const MAX_BODY_BYTES = 32_000;
const headers = { "Cache-Control": "private, no-store" };
function json(body: unknown, status = 200, extra: HeadersInit = {}) {
  return NextResponse.json(body, { status, headers: { ...headers, ...Object.fromEntries(new Headers(extra)) } });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin" && site !== "same-site") || (origin && origin !== new URL(request.url).origin)) return json({ error: "Request rejected" }, 403);
  if (!hasAgreed(request.headers.get("cookie"))) return json(NOT_AGREED.body, NOT_AGREED.status);
  const limit = await limitVisitor(request, "analyze");
  if (!limit.configured) return json({ error: "Protection unavailable" }, 503);
  if (!limit.allowed) return json({ status: "unavailable", reason: "limited" }, 429, { ...rateLimitHeaders(limit), "Retry-After": String(Math.max(1, Math.ceil((limit.reset - Date.now()) / 1000))) });
  if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") return json({ error: "Expected JSON" }, 415);
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return json({ error: "Request too large" }, 413);
  let body: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return json({ error: "Empty body" }, 400);
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) { await reader.cancel(); return json({ error: "Request too large" }, 413); }
      chunks.push(value);
    }
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object") return json({ error: "Invalid conversation" }, 400);
  const payload = body as Record<string, unknown>;
  const messages = parseChatMessages(payload.messages);
  if (!messages || !isAppLocale(payload.locale)) return json({ error: "Invalid conversation or language" }, 400);
  const answered = () => { if (limit.account !== null) recordAction(limit.account, "chat"); };
  const local = localChatReply(messages, payload.locale);
  if (local) {
    answered();
    return json(local);
  }
  if (!isGeminiConfigured()) return json({ status: "unavailable", reason: "not-configured" }, 503);
  const budget = await rateLimitChatRequest(request);
  if (!budget.configured) return json({ error: "Protection unavailable" }, 503);
  if (!budget.allowed) return json({ status: "unavailable", reason: "limited" }, 429, { "Retry-After": String(Math.max(1, Math.ceil((budget.reset - Date.now()) / 1000))) });
  const reply = await getAiChatReply(messages, payload.locale, request.signal);
  answered();
  return json(reply, reply.status === "complete" ? 200 : 503);
}
