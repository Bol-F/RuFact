import "server-only";

import { rateLimitAddress, refusedAddressToday, usedUpToday, type AnalysisRateLimit, type OpenRequestKind } from "../../../../lib/server/rate-limit.ts";
import { REQUESTS_PER_DAY } from "./account-limits.ts";
import { currentSession } from "./current-session.ts";

/** The answer of the limits, and the Telegram account of whoever is signed in. */
export interface VisitorLimit extends AnalysisRateLimit { account: number | null }

/**
 * Counts a request that needs no sign-in: in the day of whoever sent it, and then in the minute of its address. Whoever is
 * signed in has a day of their own, because a mobile operator or a school puts many people behind one address. A sign-in
 * that was ended, or that nobody can confirm right now, is none, so its requests belong to the address.
 */
export async function limitVisitor(request: Request, kind: OpenRequestKind): Promise<VisitorLimit> {
  const session = await currentSession(request.headers.get("cookie"), kind);
  if (session.state === "busy") return { ...usedUpToday(REQUESTS_PER_DAY[kind][0]), account: null };
  const account = session.state === "in" ? session.ticket.id : null;
  const refused = account === null ? await refusedAddressToday(request, kind) : null;
  return { ...refused ?? await rateLimitAddress(request, kind), account };
}
