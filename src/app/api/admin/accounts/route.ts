import { endedSessions } from "#src/modules/account/server/current-session.ts";
import { activityService } from "#src/modules/activity/server/activity.ts";
import { adminAccessFor, adminStore } from "#src/modules/admin/server/admin.ts";
import { handleAdminAccounts } from "#src/modules/admin/server/accounts-http.ts";

export const runtime = "nodejs";

function guarded(request: Request) {
  return handleAdminAccounts(request, {
    access: adminAccessFor,
    allow: async admin => await adminStore()?.allow(admin) ?? false,
    records: activityService,
    sessions: endedSessions,
    log: async entry => { await adminStore()?.writeLog(entry); },
    now: Date.now,
  });
}

// Every method goes through the same check, so that not even "method not allowed" tells a stranger the route exists.
export { guarded as GET, guarded as HEAD, guarded as OPTIONS, guarded as POST, guarded as PUT, guarded as PATCH, guarded as DELETE };
