import { sessionSecret } from "#src/modules/account/server/session.ts";
import { handleTelegramSignIn } from "#src/modules/account/server/sign-in-http.ts";
import { adminCookieAfterSignIn } from "#src/modules/admin/server/admin.ts";
import { rateLimitTelegramRequest } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleTelegramSignIn(request, {
    botToken: process.env.TELEGRAM_BOT_TOKEN?.trim(),
    secret: sessionSecret(),
    limit: rateLimitTelegramRequest,
    adminCookie: adminCookieAfterSignIn,
    now: Date.now,
    secure: process.env.NODE_ENV === "production",
  });
}
