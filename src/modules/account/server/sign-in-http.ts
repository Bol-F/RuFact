import { createHmac } from "node:crypto";
import { BodyTooLargeError, readBoundedText } from "../../../../lib/server/bounded-text.ts";
import type { AnalysisRateLimit } from "../../../../lib/server/rate-limit.ts";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { VISITS_COOKIE, visitsCookieHeader } from "#src/modules/activity/domain/visits-cookie.ts";
import { plainName } from "#src/shared/plain-name.ts";
import { issueSession, readCookie, readTicket, SESSION_COOKIE, sessionCookieHeader, telegramSession, verifyTelegramLogin } from "./session.ts";
import type { SessionTicket } from "../domain/session-ticket.ts";

export interface SignInDependencies {
  botToken: string | undefined;
  secret: string | null;
  /** False when this account has signed in too often today. Costs a command only while it has not. */
  today: (ticket: SessionTicket) => Promise<boolean>;
  /** Counts one sign-in of one Telegram account, which is named by a keyed hash. */
  limit: (account: string) => Promise<Pick<AnalysisRateLimit, "allowed" | "configured">>;
  /** The admin's second cookie, or null for everybody else. Telegram signed the hash, so it names this one sign-in. */
  adminCookie: (userId: number, loginHash: string) => Promise<string | null>;
  /** Whether this very sign-in was ended already: the same signed data must not bring it back. */
  isEnded: (ticket: SessionTicket) => Promise<boolean>;
  /** The sign-in that this browser had until now. Its cookie is overwritten, so a copy of it must stop working too. */
  replaced: (before: SessionTicket) => Promise<void>;
  /** Called once the sign-in counts, with the name that Telegram signed. */
  signedIn: (ticket: SessionTicket, person: { id: number; name?: string; username?: string }) => void;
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

  const login = body as { hash: string; auth_date: unknown; first_name?: unknown; username?: unknown };
  const ticket = telegramSession(userId, login, secret);
  try {
    if (!await deps.today(ticket)) return refuse("Слишком много попыток.", 429);
  } catch {
    return refuse("Вход временно недоступен.", 503);
  }
  const limit = await deps.limit(createHmac("sha256", secret).update(`sign-in:${userId}`, "utf8").digest("hex"));
  if (!limit.configured) return refuse("Вход временно недоступен.", 503);
  if (!limit.allowed) return refuse("Слишком много попыток.", 429);

  try {
    if (await deps.isEnded(ticket)) return refuse("Не удалось проверить вход через Telegram.", 401);
  } catch {
    return refuse("Вход временно недоступен.", 503);
  }
  const before = readTicket(readCookie(request.headers.get("cookie"), SESSION_COOKIE), now, secret);
  // The new sign-in counts either way, so trouble with the old one is not an error here.
  if (before && before.number !== ticket.number) await deps.replaced(before).catch(() => undefined);

  const adminCookie = await deps.adminCookie(userId, login.hash);
  // Each person agrees to records for themselves. A mark that somebody else left in this browser must not speak for them.
  const staleMark = readCookie(request.headers.get("cookie"), VISITS_COOKIE) !== null && before?.id !== userId;
  const response = Response.json({ ok: true }, { headers });
  response.headers.append("Set-Cookie", sessionCookieHeader(issueSession(ticket, now, secret), deps.secure));
  if (adminCookie) response.headers.append("Set-Cookie", adminCookie);
  if (staleMark) response.headers.append("Set-Cookie", visitsCookieHeader(false, deps.secure));
  const name = plainName(login.first_name, 64), username = plainName(login.username, 32);
  deps.signedIn(ticket, { id: userId, ...(name && { name }), ...(username && { username }) });
  return response;
}
