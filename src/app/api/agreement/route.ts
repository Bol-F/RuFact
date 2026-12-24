import { currentSession, signedTicket } from "#src/modules/account/server/current-session.ts";
import { forgetTexts, historyAvailable } from "#src/modules/account/server/history.ts";
import { activityService, recordsOffered } from "#src/modules/activity/server/activity.ts";
import { handleAgreement } from "#src/modules/activity/server/agreement-http.ts";
import { forgetBotAgreement, telegramPerson } from "#src/modules/telegram/server/bot-account.ts";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleAgreement(request, {
    ticket: signedTicket, session: currentSession, records: activityService, offered: recordsOffered, person: telegramPerson,
    historyKept: historyAvailable,
    forgetTexts: async id => { await Promise.all([forgetTexts(id), forgetBotAgreement(id)]); },
    onVercel: process.env.VERCEL === "1", secure: process.env.NODE_ENV === "production",
  });
}
