import type { EndedSessions } from "#src/modules/account/application/ended-sessions.ts";
import type { ActivityService } from "#src/modules/activity/application/activity-service.ts";
import { NO_STORE as headers, refuse } from "#src/platform/http/json-body.ts";
import { isAccountKey } from "../domain/accounts.ts";
import type { AdminAction, AdminLogEntry } from "../domain/admin-log.ts";
import { adminRequest, type AdminRequestDependencies } from "./admin-request.ts";

export interface AdminAccountDependencies extends AdminRequestDependencies {
  records: () => ActivityService | null;
  sessions: () => EndedSessions | null;
  log: (entry: AdminLogEntry) => Promise<void>;
  now: () => number;
}

/** Signs somebody out, or erases what is left of a deleted account. The panel can change nothing else about people. */
export async function handleAdminAccounts(request: Request, deps: AdminAccountDependencies): Promise<Response> {
  const asked = await adminRequest(request, deps);
  if (asked instanceof Response) return asked;
  const { admin, body: { action, account: key, session } } = asked;
  const records = deps.records(), sessions = deps.sessions();
  if (!records || !sessions) return refuse("unavailable", 503);
  if (!isAccountKey(key) || (action !== "end-session" && action !== "end-all" && action !== "erase")) return refuse("invalid", 400);
  // What was asked for is done by then. Trouble with the log must not look like a failure, or the admin would do it twice.
  const written = (done: AdminAction) => deps.log({ at: deps.now(), admin, action: done, account: key })
    .catch(() => { console.error("The admin log could not be written."); });
  try {
    if (action === "erase") {
      if (!await records.erase(key)) return refuse("missing", 410);
      await written("account-erase");
      return Response.json({ erased: true }, { headers });
    }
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
    await written(action === "end-session" ? "session-end" : "sessions-end");
    const left = await records.recordsByKey(key);
    return Response.json({ signIns: await sessions.stillOpen(id, left.signIns) }, { headers });
  } catch { return refuse("unavailable", 503); }
}
