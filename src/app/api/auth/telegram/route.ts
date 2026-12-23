import { NextResponse } from "next/server";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { issueSession, sessionCookieHeader, sessionSecret, verifyTelegramLogin } from "#src/modules/account/server/session.ts";
import { adminCookieAfterSignIn } from "#src/modules/admin/server/admin.ts";
import { rateLimitSupportRequest } from "@/lib/server/rate-limit";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

/** Telegram Login Widget callback: verify the signed data, then set our own signed cookie. */
export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = sessionSecret();
  if (!botToken || !secret) return NextResponse.json({ error: "Вход временно недоступен." }, { status: 503, headers });
  const limit = await rateLimitSupportRequest(request);
  if (!limit.configured) return NextResponse.json({ error: "Вход временно недоступен." }, { status: 503, headers });
  if (!limit.allowed) return NextResponse.json({ error: "Слишком много попыток." }, { status: 429, headers });
  if (Number(request.headers.get("content-length")) > 4_000) return NextResponse.json({ error: "Слишком большой запрос." }, { status: 413, headers });
  let body: unknown;
  try { body = JSON.parse(await request.text()); } catch { return NextResponse.json({ error: "Неверный запрос." }, { status: 400, headers }); }
  const now = Date.now();
  const userId = verifyTelegramLogin(body, botToken, now);
  if (userId === null) return NextResponse.json({ error: "Не удалось проверить вход через Telegram." }, { status: 401, headers });
  // The hash is part of what Telegram signed, so it names this one sign-in: it opens the admin panel at most once.
  const adminCookie = await adminCookieAfterSignIn(userId, String((body as { hash: string }).hash));
  const response = NextResponse.json({ ok: true }, { headers });
  response.headers.append("Set-Cookie", sessionCookieHeader(issueSession(userId, now, secret), process.env.NODE_ENV === "production"));
  if (adminCookie) response.headers.append("Set-Cookie", adminCookie);
  return response;
}
