import { createHmac } from "node:crypto";
import { BodyTooLargeError, readBoundedText } from "../../../../lib/server/bounded-text.ts";
import type { AnalysisRateLimit } from "../../../../lib/server/rate-limit.ts";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { issueSession, sessionCookieHeader, verifyTelegramLogin } from "./session.ts";

export interface SignInDependencies {
  botToken: string | undefined;
  secret: string | null;
  /** Counts one sign-in of one Telegram account, which is named by a keyed hash. */
  limit: (account: string) => Promise<Pick<AnalysisRateLimit, "allowed" | "configured">>;
  /** The admin's second cookie, or null for everybody else. Telegram signed the hash, so it names this one sign-in. */
  adminCookie: (userId: number, loginHash: string) => Promise<string | null>;
  now: () => number;
  /** Cookies only over HTTPS. */
  secure: boolean;
}

const MAX_BODY_BYTES = 4_000;
const headers = { "Cache-Control": "private, no-store" };
const refuse = (error: string, status: number) => Response.json({ error }, { status, headers });

/**
 * What the bot's button brings back: verify the signed data, then set our own signed cookie.
 *
 * Sign-ins are counted after Telegram's signature, for each account by itself. Made-up requests therefore cost no
 * database command, and nobody can use up the sign-ins of others, not even from the same address.
 */
export async function handleTelegramSignIn(request: Request, deps: SignInDependencies): Promise<Response> {
  const { botToken, secret } = deps;
  if (!isStrictSameOrigin(request)) return refuse("Запрос отклонён.", 403);
  if (!botToken || !secret) return refuse("Вход временно недоступен.", 503);

  let body: unknown;
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(3_000)]);
    body = JSON.parse(await readBoundedText(request, { maxBytes: MAX_BODY_BYTES, signal }));
  } catch (error) {
    return error instanceof BodyTooLargeError ? refuse("Слишком большой запрос.", 413) : refuse("Неверный запрос.", 400);
  }
  const now = deps.now();
  const userId = verifyTelegramLogin(body, botToken, now);
  if (userId === null) return refuse("Не удалось проверить вход через Telegram.", 401);

  const limit = await deps.limit(createHmac("sha256", secret).update(`sign-in:${userId}`, "utf8").digest("hex"));
  if (!limit.configured) return refuse("Вход временно недоступен.", 503);
  if (!limit.allowed) return refuse("Слишком много попыток.", 429);

  const adminCookie = await deps.adminCookie(userId, (body as { hash: string }).hash);
  const response = Response.json({ ok: true }, { headers });
  response.headers.append("Set-Cookie", sessionCookieHeader(issueSession(userId, now, secret), deps.secure));
  if (adminCookie) response.headers.append("Set-Cookie", adminCookie);
  return response;
}
