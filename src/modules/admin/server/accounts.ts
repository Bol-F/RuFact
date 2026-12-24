import "server-only";

import { endedSessions } from "#src/modules/account/server/current-session.ts";
import { historyService } from "#src/modules/account/server/history.ts";
import { activityService } from "#src/modules/activity/server/activity.ts";
import { planEntitlementsOf } from "#src/modules/billing/server/plans.ts";
import { createAccountPanel } from "../application/account-panel.ts";
import { adminStore } from "./admin.ts";

/** Null when there is no database. Ask adminAccessFor first: nothing in here checks who is asking. */
export function accountPanel() {
  const records = activityService(), sessions = endedSessions(), openings = adminStore();
  return records && sessions && openings
    ? createAccountPanel({ records, sessions, openings, plans: planEntitlementsOf, texts: (id, agreed) => historyService()?.readable(id, agreed) ?? null, now: Date.now }) : null;
}
