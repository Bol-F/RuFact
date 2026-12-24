import { NextResponse } from "next/server";
import { FREE_LIMITS, PLANS, PLAN_DURATION_DAYS, PLAN_IDS, limitsFor } from "#src/modules/billing/domain/plans.ts";
import { handlePlanInvoiceRequest } from "#src/modules/billing/server/plan-http.ts";
import { createPlanInvoice, planEntitlementsOf, plansEnabled } from "#src/modules/billing/server/plans.ts";
import { rateLimitPlanRequest } from "#src/platform/rate-limit.ts";
import { currentSession, signedTicket } from "#src/modules/account/server/current-session.ts";
import { isFromOtherSite } from "#src/platform/http/strict-origin.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

/** Public plan table plus the caller's own status. The table is the server's; nothing here is client-supplied. */
export async function GET(request: Request) {
  if (isFromOtherSite(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const session = await currentSession(request.headers.get("cookie"), "plan");
  // The table needs no database. When the day is used up, or nobody can say whether the sign-in still counts, only the
  // person's own plan is left out, and the answer says so: no plan and an unknown plan are not the same.
  const found = session.state === "in" ? await planEntitlementsOf([session.ticket.id]).catch(() => null) : session.state === "out" ? [null] : null;
  const currentKnown = found !== null, entitlement = found?.[0] ?? null;
  return NextResponse.json({
    enabled: plansEnabled(),
    durationDays: PLAN_DURATION_DAYS,
    free: FREE_LIMITS,
    plans: PLAN_IDS.map(id => ({ id, ...PLANS[id] })),
    signedIn: session.state !== "out",
    current: entitlement ? { plan: entitlement.plan, expiresAt: entitlement.expiresAt } : null,
    currentKnown,
    limits: currentKnown ? limitsFor(entitlement) : null,
  }, { headers });
}

/** Buying a plan. The order of the checks is in the handler, where tests can reach it. */
export function POST(request: Request) {
  return handlePlanInvoiceRequest(request, {
    hasCookie: request => signedTicket(request.headers.get("cookie")) !== null,
    session: request => currentSession(request.headers.get("cookie"), "invoice"),
    enabled: plansEnabled,
    limit: rateLimitPlanRequest,
    createInvoice: createPlanInvoice,
  });
}
