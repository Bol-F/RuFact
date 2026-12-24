import { isAppLocale, type AppLocale } from "../../../../lib/i18n.ts";
import { BodyTooLargeError, readBoundedText } from "../../../../lib/server/bounded-text.ts";
import type { AnalysisRateLimit } from "../../../../lib/server/rate-limit.ts";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { PlanError } from "../application/plan-service.ts";
import { isPlanId, type PlanId } from "../domain/plans.ts";

interface PlanHttpDependencies {
  /** The Telegram account of a valid session cookie, or null. */
  signedInUser: (request: Request) => number | null;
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
  const telegramUserId = deps.signedInUser(request);
  if (telegramUserId === null) return refuse("Войдите через Telegram.", 401);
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
