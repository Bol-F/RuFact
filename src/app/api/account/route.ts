import { currentSession, endedSessions, signedTicket } from "#src/modules/account/server/current-session.ts";
import { forgetHistory } from "#src/modules/account/server/history.ts";
import { activityService, recordsOffered } from "#src/modules/activity/server/activity.ts";
import { handleAccount } from "#src/modules/activity/server/activity-http.ts";
import { endAdminSession } from "#src/modules/admin/server/admin.ts";
import { forgetBotSettings, telegramPerson } from "#src/modules/telegram/server/bot-account.ts";

export const runtime = "nodejs";

function handler(request: Request) {
  return handleAccount(request, {
    ticket: signedTicket, session: currentSession, sessions: endedSessions, records: activityService, offered: recordsOffered, now: Date.now,
    person: telegramPerson, endAdminSession,
    forgetTheRest: async id => { await Promise.all([forgetHistory(id), forgetBotSettings(id)]); },
    onVercel: process.env.VERCEL === "1", secure: process.env.NODE_ENV === "production",
  });
}

export { handler as GET, handler as POST };
