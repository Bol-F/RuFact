import { isAppLocale, type AppLocale } from "../../../../lib/i18n.ts";
import { BodyTooLargeError, readBoundedText } from "../../../../lib/server/bounded-text.ts";
import type { AnalysisRateLimit } from "../../../../lib/server/rate-limit.ts";
import { NOT_SIGNED_IN_STATUS, type SignedIn } from "#src/modules/account/application/session-check.ts";
import { hasAgreed, NOT_AGREED } from "#src/modules/privacy/domain/agreement.ts";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { PlanError } from "../application/plan-service.ts";
import { isPlanId, type PlanId } from "../domain/plans.ts";

interface PlanHttpDependencies {
  /** A session cookie with a valid signature. Enough to turn strangers away without the database, not enough to buy. */
  hasCookie: (request: Request) => boolean;
  /** Who is signed in. This asks the database whether the sign-in was ended. */
  session: (request: Request) => Promise<SignedIn>;
  enabled: () => boolean;
  /** Counts one invoice request, both for the address it comes from and for the signed-in account. */
  limit: (request: Request, telegramUserId: number) => Promise<Pick<AnalysisRateLimit, "allowed" | "configured">>;
  createInvoice: (input: { plan: PlanId; locale: AppLocale; telegramUserId: number }) => Promise<{ url: string }>;
}

const MAX_BODY_BYTES = 1_000;
const headers = { "Cache-Control": "private, no-store" };
const refuse = (error: string, status: number) => Response.json({ error }, { status, headers });

/**
 * Creates an invoice link for the signed-in Telegram user. The amount is chosen by the server from the plan id.
 * Like the Stars route, it checks all it can without the database first, and only then counts the request.
 */
export async function handlePlanInvoiceRequest(request: Request, deps: PlanHttpDependencies): Promise<Response> {
  if (!isStrictSameOrigin(request)) return refuse("Запрос отклонён.", 403);
  if (!hasAgreed(request.headers.get("cookie"))) return refuse(NOT_AGREED.body.error, NOT_AGREED.status);
  if (!deps.hasCookie(request)) return refuse("Войдите через Telegram.", 401);
  if (!deps.enabled()) return refuse("Оплата временно недоступна.", 503);

  let body: unknown;
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(3_000)]);
    body = JSON.parse(await readBoundedText(request, { maxBytes: MAX_BODY_BYTES, signal }));
  } catch (error) {
    return error instanceof BodyTooLargeError ? refuse("Слишком большой запрос.", 413) : refuse("Неверный запрос.", 400);
  }
  const { plan, locale }: Record<string, unknown> = body && typeof body === "object" ? { ...body } : {};
  if (!isPlanId(plan)) return refuse("Неверный тариф.", 400);

  const session = await deps.session(request);
  if (session.state !== "in") {
    const error = { out: "Войдите через Telegram.", busy: "Слишком много запросов.", silent: "Оплата временно недоступна." }[session.state];
    return refuse(error, NOT_SIGNED_IN_STATUS[session.state]);
  }
  const telegramUserId = session.ticket.id;

  try {
    const limit = await deps.limit(request, telegramUserId);
    if (!limit.configured) return refuse("Оплата временно недоступна.", 503);
    if (!limit.allowed) return refuse("Слишком много запросов.", 429);
    const { url } = await deps.createInvoice({ plan, locale: isAppLocale(locale) ? locale : "ru", telegramUserId });
    return Response.json({ url }, { headers });
  } catch (error) {
    const code = error instanceof PlanError ? error.code : "unavailable";
    if (code === "invalid-input") return refuse("Неверный тариф.", 400);
    if (code === "not-allowed") return refuse("У вас уже действует более высокий тариф.", 409);
    return refuse("Оплата временно недоступна.", 503);
  }
}
