import { NextResponse } from "next/server";

import { rateLimitHeaders } from "#src/platform/rate-limit.ts";
import { checkSources } from "#src/modules/verification/server/source-check.ts";
import { requestStyleRating } from "#src/modules/verification/server/style-rating.ts";
import { isAppLocale, type AppLocale } from "#src/shared/i18n/i18n.ts";
import { resolveAnalysis } from "#src/modules/verification/application/resolve-analysis.ts";
import { BodyTooLargeError, readBoundedText } from "#src/platform/http/bounded-text.ts";
import { isSearchTopic, type SearchTopic } from "#src/shared/search-topics.ts";
import { withoutSession } from "#src/modules/account/server/session.ts";
import { hasAgreed, NOT_AGREED } from "#src/modules/privacy/domain/agreement.ts";
import { limitVisitor } from "#src/modules/account/server/visitor-limits.ts";
import { recordAction } from "#src/modules/activity/server/activity.ts";

const MAX_TEXT_LENGTH = 5_000;
const MAX_BODY_BYTES = 24_000;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export const maxDuration = 30;
/** The function is cut at 30 s, counted from the arrival of the request. Leaves room to start up and to answer. */
const ANSWER_WITHIN_MS = 27_000;

function jsonResponse(
  payload: unknown,
  status = 200,
  additionalHeaders?: HeadersInit,
) {
  return NextResponse.json(payload, {
    status,
    headers: { ...NO_STORE_HEADERS, ...Object.fromEntries(new Headers(additionalHeaders)) },
  });
}

function isSameOriginRequest(request: Request) {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "same-site") {
    return false;
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }

  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost ?? request.headers.get("host");
  if (!host) {
    return false;
  }

  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  // The clock starts here, not at the search: the guards below may each wait for Redis.
  const deadlineAt = performance.now() + ANSWER_WITHIN_MS;
  if (!isSameOriginRequest(request)) {
    return jsonResponse({ error: "Запрос отклонён." }, 403);
  }
  if (!hasAgreed(request.headers.get("cookie"))) return jsonResponse(NOT_AGREED.body, NOT_AGREED.status);

  const rateLimit = await limitVisitor(request, "analyze");
  if (!rateLimit.configured) {
    return jsonResponse(
      { error: "Защита от перегрузки временно недоступна." },
      503,
    );
  }
  if (!rateLimit.allowed) {
    const retryAfter = Math.max(
      1,
      Math.ceil((rateLimit.reset - Date.now()) / 1_000),
    );
    return jsonResponse(
      { error: "Слишком много запросов. Попробуйте немного позже." },
      429,
      {
        ...rateLimitHeaders(rateLimit),
        "Retry-After": String(retryAfter),
      },
    );
  }

  const contentType =
    request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ??
    "";
  if (contentType !== "application/json") {
    return jsonResponse(
      { error: "Используйте Content-Type application/json." },
      415,
    );
  }

  let body: unknown;
  try {
    const rawBody = await readBoundedText(request, {
      maxBytes: MAX_BODY_BYTES,
      signal: request.signal,
    });
    body = JSON.parse(rawBody);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return jsonResponse({ error: "Тело запроса слишком большое." }, 413);
    }
    return jsonResponse(
      { error: "Тело запроса должно содержать JSON." },
      400,
    );
  }

  if (!body || typeof body !== "object" || !("text" in body)) {
    return jsonResponse({ error: "Добавьте поле text в запрос." }, 400);
  }

  const { text, useGemini, locale: requestedLocale, topic: requestedTopic } = body as {
    text?: unknown;
    useGemini?: unknown;
    locale?: unknown;
    topic?: unknown;
  };

  const locale: AppLocale = isAppLocale(requestedLocale) ? requestedLocale : "uz";
  if (requestedTopic !== undefined && !isSearchTopic(requestedTopic)) {
    return jsonResponse({ error: "Invalid search topic." }, 400);
  }
  const topic: SearchTopic = requestedTopic ?? "general";

  if (
    typeof useGemini !== "undefined" &&
    typeof useGemini !== "boolean"
  ) {
    return jsonResponse(
      { error: "Поле useGemini должно быть логическим значением." },
      400,
    );
  }

  if (typeof text !== "string" || text.trim().length === 0) {
    return jsonResponse({ error: "Введите текст для проверки." }, 400);
  }

  const normalizedText = text.trim();

  if (normalizedText.length > MAX_TEXT_LENGTH) {
    return jsonResponse(
      { error: "Текст не должен превышать 5000 символов." },
      400,
    );
  }

  // The check itself reads only the cookie's signature. When the sign-in was ended, or nobody can tell, the free limits apply.
  const visitor = rateLimit.account === null ? withoutSession(request) : request;
  if (rateLimit.account !== null) recordAction(rateLimit.account, "check");
  const mlEndpoint = process.env.ML_API_URL?.trim();

  return jsonResponse(await resolveAnalysis({
    text: normalizedText, locale, topic, mlConfigured: Boolean(mlEndpoint),
    useGemini: typeof useGemini === "boolean" ? useGemini : undefined,
  }, {
    requestMl: text => mlEndpoint ? requestStyleRating(mlEndpoint, text, request.signal)
      : Promise.resolve({ ok: false as const }),
    getAssessment: (text, outputLocale, inputLanguage, topic = "general") =>
      checkSources(visitor, { text, locale: outputLocale, inputLanguage, topic, signal: request.signal }, { deadlineAt, route: "web" }),
  }));
}
