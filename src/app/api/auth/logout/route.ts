import { endSession, signedTicket } from "#src/modules/account/server/current-session.ts";
import { recordSignOut } from "#src/modules/activity/server/activity.ts";
import { signOut } from "#src/modules/activity/server/activity-http.ts";
import { endAdminSession } from "#src/modules/admin/server/admin.ts";
import { refuse } from "#src/platform/http/json-body.ts";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return refuse("rejected", 403);
  return signOut(request.headers.get("cookie"), {
    ticket: signedTicket, end: endSession, endAdminSession, ended: ticket => recordSignOut(request, ticket), secure: process.env.NODE_ENV === "production",
  });
}
