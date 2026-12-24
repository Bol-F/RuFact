import { endedSessions } from "#src/modules/account/server/current-session.ts";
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
    isEnded: async ticket => {
      const sessions = endedSessions();
      if (!sessions) throw new Error("No database");
      return sessions.isEnded(ticket);
    },
    replaced: async before => { await endedSessions()?.end(before.number); },
    now: Date.now,
    secure: process.env.NODE_ENV === "production",
  });
}
