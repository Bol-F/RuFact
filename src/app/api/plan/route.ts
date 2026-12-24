import { NextResponse } from "next/server";
import { FREE_LIMITS, PLANS, PLAN_DURATION_DAYS, PLAN_IDS, limitsFor } from "#src/modules/billing/domain/plans.ts";
import { handlePlanInvoiceRequest } from "#src/modules/billing/server/plan-http.ts";
import { createPlanInvoice, planToShow, plansEnabled } from "#src/modules/billing/server/plans.ts";
import { rateLimitPlanRequest } from "@/lib/server/rate-limit";
import { readCookie, readSession, sessionSecret, SESSION_COOKIE } from "#src/modules/account/server/session.ts";
import { isFromOtherSite } from "#src/platform/http/strict-origin.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

function currentUser(request: Request) {
  return readSession(readCookie(request.headers.get("cookie"), SESSION_COOKIE), Date.now(), sessionSecret());
}

/** Public plan table plus the caller's own status. The table is the server's; nothing here is client-supplied. */
export async function GET(request: Request) {
  if (isFromOtherSite(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const userId = currentUser(request);
  const entitlement = userId ? await planToShow(userId) : null;
  if (entitlement === "limited") return NextResponse.json({ error: "Слишком много запросов." }, { status: 429, headers });
  const limits = limitsFor(entitlement);
  return NextResponse.json({
    enabled: plansEnabled(),
    durationDays: PLAN_DURATION_DAYS,
    free: FREE_LIMITS,
    plans: PLAN_IDS.map(id => ({ id, ...PLANS[id] })),
    signedIn: userId !== null,
    current: entitlement ? { plan: entitlement.plan, expiresAt: entitlement.expiresAt } : null,
    limits,
  }, { headers });
}

/** Buying a plan. The order of the checks is in the handler, where tests can reach it. */
export function POST(request: Request) {
  return handlePlanInvoiceRequest(request, {
    signedInUser: currentUser,
    enabled: plansEnabled,
    limit: rateLimitPlanRequest,
    createInvoice: createPlanInvoice,
  });
}
