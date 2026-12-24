import { NextResponse } from "next/server";
import { isAppLocale } from "@/lib/i18n";
import { FREE_LIMITS, PLANS, PLAN_DURATION_DAYS, PLAN_IDS, limitsFor } from "#src/modules/billing/domain/plans.ts";
import { createPlanInvoice, planEntitlementOf, plansEnabled } from "#src/modules/billing/server/plans.ts";
import { PlanError } from "#src/modules/billing/application/plan-service.ts";
import { rateLimitSupportRequest } from "@/lib/server/rate-limit";
import { NOT_SIGNED_IN_STATUS } from "#src/modules/account/application/session-check.ts";
import { currentSession } from "#src/modules/account/server/current-session.ts";
import { isFromOtherSite, isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

/** Public plan table plus the caller's own status. The table is the server's; nothing here is client-supplied. */
export async function GET(request: Request) {
  if (isFromOtherSite(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const session = await currentSession(request.headers.get("cookie"), "plan");
  if (session.state === "busy") return NextResponse.json({ error: "Слишком много запросов." }, { status: 429, headers });
  // The table needs no database. While nobody can say whether the sign-in still counts, only the person's own plan is left out.
  const entitlement = session.state === "in" ? await planEntitlementOf(session.ticket.id) : null;
  const limits = limitsFor(entitlement);
  return NextResponse.json({
    enabled: plansEnabled(),
    durationDays: PLAN_DURATION_DAYS,
    free: FREE_LIMITS,
    plans: PLAN_IDS.map(id => ({ id, ...PLANS[id] })),
    signedIn: session.state !== "out",
    current: entitlement ? { plan: entitlement.plan, expiresAt: entitlement.expiresAt } : null,
    limits,
  }, { headers });
}

/** Creates an invoice link for the signed-in Telegram user. The amount is chosen by the server from the plan id. */
export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const session = await currentSession(request.headers.get("cookie"));
  if (session.state !== "in") {
    const error = session.state === "out" ? "Войдите через Telegram." : session.state === "busy" ? "Слишком много запросов." : "Оплата временно недоступна.";
    return NextResponse.json({ error }, { status: NOT_SIGNED_IN_STATUS[session.state], headers });
  }
  if (Number(request.headers.get("content-length")) > 1_000) return NextResponse.json({ error: "Слишком большой запрос." }, { status: 413, headers });
  let body: unknown;
  try { body = JSON.parse(await request.text()); } catch { return NextResponse.json({ error: "Неверный запрос." }, { status: 400, headers }); }
  const record = body && typeof body === "object" ? body as Record<string, unknown> : {};
  const locale = isAppLocale(record.locale) ? record.locale : "ru";
  const limit = await rateLimitSupportRequest(request);
  if (!limit.configured) return NextResponse.json({ error: "Оплата временно недоступна." }, { status: 503, headers });
  if (!limit.allowed) return NextResponse.json({ error: "Слишком много запросов." }, { status: 429, headers });
  try {
    const { url } = await createPlanInvoice({ plan: record.plan, locale, telegramUserId: session.ticket.id });
    return NextResponse.json({ url }, { headers });
  } catch (error) {
    const code = error instanceof PlanError ? error.code : "unavailable";
    const status = code === "invalid-input" ? 400 : code === "not-allowed" ? 409 : 503;
    const message = code === "not-allowed" ? "У вас уже действует более высокий тариф." : code === "invalid-input" ? "Неверный тариф." : "Оплата временно недоступна.";
    return NextResponse.json({ error: message }, { status, headers });
  }
}
