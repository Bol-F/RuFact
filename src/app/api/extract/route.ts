import { NextResponse } from "next/server";

import { MAX_DOCUMENT_BYTES } from "#src/modules/documents/domain/document.ts";
import { rateLimitHeaders } from "#src/platform/rate-limit.ts";
import { limitVisitor } from "#src/modules/account/server/visitor-limits.ts";
import { recordAction } from "#src/modules/activity/server/activity.ts";
import { hasAgreed, NOT_AGREED } from "#src/modules/privacy/domain/agreement.ts";
import { extractDocument, ExtractionError } from "#src/modules/documents/server/extract-document.ts";
import { BodyTooLargeError, readBoundedBytes } from "#src/platform/http/bounded-text.ts";
import { isOwnOrigin } from "#src/platform/http/strict-origin.ts";

const MAX_MULTIPART_BYTES = MAX_DOCUMENT_BYTES + 256 * 1024;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export const maxDuration = 20;

function jsonResponse(
  payload: unknown,
  status = 200,
  additionalHeaders?: HeadersInit,
) {
  return NextResponse.json(payload, {
    status,
    headers: {
      ...NO_STORE_HEADERS,
      ...Object.fromEntries(new Headers(additionalHeaders)),
    },
  });
}

export async function POST(request: Request) {
  if (!isOwnOrigin(request)) {
    return jsonResponse({ error: "Запрос отклонён." }, 403);
  }
  if (!hasAgreed(request.headers.get("cookie"))) return jsonResponse(NOT_AGREED.body, NOT_AGREED.status);

  const rateLimit = await limitVisitor(request, "extract");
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

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    return jsonResponse({ error: "Загрузите файл как multipart/form-data." }, 415);
  }

  try {
    // The form is parsed only after its bytes were counted: the parser itself knows no limit.
    const bytes = await readBoundedBytes(request, { maxBytes: MAX_MULTIPART_BYTES, signal: request.signal });
    const body = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
    const file = body.get("file");
    if (!(file instanceof File)) {
      return jsonResponse({ error: "Добавьте файл в поле file." }, 400);
    }
    if (file.size === 0) {
      return jsonResponse({ error: "Файл пуст." }, 400);
    }
    if (file.size > MAX_DOCUMENT_BYTES) throw new BodyTooLargeError();

    const extracted = await extractDocument(file);
    if (rateLimit.account !== null) recordAction(rateLimit.account, "upload");
    return jsonResponse(extracted);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return jsonResponse({ error: "Файл слишком большой. Максимальный размер — 3 МБ." }, 413);
    }
    if (error instanceof ExtractionError) {
      return jsonResponse({ error: error.message }, error.status);
    }
    return jsonResponse(
      { error: "Не удалось прочитать файл. Проверьте, что он не повреждён." },
      422,
    );
  }
}
