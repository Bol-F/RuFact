import { endedSessions, endSession } from "#src/modules/account/server/current-session.ts";
import { takeTurn } from "#src/modules/account/server/account-limits.ts";
import { sessionSecret } from "#src/modules/account/server/session.ts";
import { handleTelegramSignIn } from "#src/modules/account/server/sign-in-http.ts";
import { recordSignIn, recordSignOut } from "#src/modules/activity/server/activity.ts";
import { adminCookieAfterSignIn, isAdmin } from "#src/modules/admin/server/admin.ts";
import { rateLimitTelegramRequest } from "@/lib/server/rate-limit";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleTelegramSignIn(request, {
    botToken: process.env.TELEGRAM_BOT_TOKEN?.trim(),
    secret: sessionSecret(),
    today: async ticket => await takeTurn(isAdmin(ticket.id) ? "admin-sign-in" : "sign-in", ticket)?.count() ?? false,
    limit: rateLimitTelegramRequest,
    adminCookie: adminCookieAfterSignIn,
    isEnded: async ticket => {
      const sessions = endedSessions();
      if (!sessions) throw new Error("No database");
      return sessions.isEnded(ticket);
    },
    replaced: async before => { if (await endSession(before) === "ended") recordSignOut(before); },
    signedIn: (ticket, person) => recordSignIn(request, ticket, person),
    now: Date.now,
    secure: process.env.NODE_ENV === "production",
  });
}
