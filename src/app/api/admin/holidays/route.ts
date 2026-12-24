import { revalidatePath } from "next/cache";
import { adminAccessFor, adminStore } from "#src/modules/admin/server/admin.ts";
import { handleAdminHolidays } from "#src/modules/admin/server/holidays-http.ts";
import { ADMIN_LOG_SHOWN } from "#src/modules/admin/domain/admin-log.ts";
import { holidayService } from "#src/modules/holidays/server/holidays.ts";

export const runtime = "nodejs";

function guarded(request: Request) {
  return handleAdminHolidays(request, {
    access: adminAccessFor,
    allow: async admin => await adminStore()?.allow(admin) ?? false,
    holidays: holidayService,
    log: async entry => { await adminStore()?.writeLog(entry); },
    latest: async () => await adminStore()?.latestLog(ADMIN_LOG_SHOWN, Date.now()) ?? [],
    changed: () => revalidatePath("/holidays.json"),
    now: Date.now,
  });
}

// Every method goes through the same check, so that not even "method not allowed" tells a stranger the route exists.
export { guarded as GET, guarded as HEAD, guarded as OPTIONS, guarded as POST, guarded as PUT, guarded as PATCH, guarded as DELETE };
