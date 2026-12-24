import { currentSession } from "#src/modules/account/server/current-session.ts";
import { activityService, recordsOffered } from "#src/modules/activity/server/activity.ts";
import { handleVisit } from "#src/modules/activity/server/activity-http.ts";

export const runtime = "nodejs";

export function POST(request: Request) {
  return handleVisit(request, {
    session: currentSession, records: activityService, offered: recordsOffered, now: Date.now,
    onVercel: process.env.VERCEL === "1", secure: process.env.NODE_ENV === "production",
  });
}
