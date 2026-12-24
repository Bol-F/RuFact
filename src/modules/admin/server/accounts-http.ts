import type { EndedSessions } from "#src/modules/account/application/ended-sessions.ts";
import type { ActivityService } from "#src/modules/activity/application/activity-service.ts";
import { NO_STORE as headers, refuse } from "#src/platform/http/json-body.ts";
import { isAccountKey } from "../domain/accounts.ts";
import type { AdminLogEntry } from "../domain/admin-log.ts";
import { adminRequest, type AdminRequestDependencies } from "./admin-request.ts";

export interface AdminAccountDependencies extends AdminRequestDependencies {
  records: () => ActivityService | null;
  sessions: () => EndedSessions | null;
  log: (entry: AdminLogEntry) => Promise<void>;
  now: () => number;
}

/** Signs somebody out: in one browser, or everywhere. The panel can change nothing else about an account. */
export async function handleAdminAccounts(request: Request, deps: AdminAccountDependencies): Promise<Response> {
  const asked = await adminRequest(request, deps);
  if (asked instanceof Response) return asked;
  const { admin, body: { action, account: key, session } } = asked;
  const records = deps.records(), sessions = deps.sessions();
  if (!records || !sessions) return refuse("unavailable", 503);
  if (!isAccountKey(key) || (action !== "end-session" && action !== "end-all")) return refuse("invalid", 400);
  try {
    const { account, signIns } = await records.recordsByKey(key);
    if (!account) return refuse("missing", 410);
    const { id } = account.person;
    if (id === admin) return refuse("own", 409);
    if (action === "end-session") {
      // Only what stands in this account's list. A made-up value must not fill the database.
      const signIn = signIns.find(found => found.session === session);
      if (!signIn) return refuse("missing", 410);
      await sessions.end(signIn.session);
      await records.removeSignIns(id, [signIn.session]);
    } else {
      // Also the sign-ins from before the person agreed, which are in no list.
      await sessions.endAll(id);
      await records.removeSignIns(id, signIns.map(found => found.session));
    }
    // It is done by now. Trouble with the log must not look like a failure, or the admin would do it twice.
    await deps.log({ at: deps.now(), admin, action: action === "end-session" ? "session-end" : "sessions-end", account: key }).catch(() => {
      console.error("The admin log could not be written.");
    });
    const left = await records.recordsByKey(key);
    return Response.json({ signIns: await sessions.stillOpen(id, left.signIns) }, { headers });
  } catch { return refuse("unavailable", 503); }
}
