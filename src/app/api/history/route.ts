import { NextResponse } from "next/server";
import { isHistoryId, isHistoryKind } from "#src/modules/account/domain/history-payload.ts";
import { BodyTooLargeError, readBoundedText } from "@/lib/server/bounded-text";
import { NOT_SIGNED_IN_STATUS } from "#src/modules/account/application/session-check.ts";
import { currentSession, endedSessions, signedTicket } from "#src/modules/account/server/current-session.ts";
import { historyService } from "#src/modules/account/server/history.ts";
import { recordAction } from "#src/modules/activity/server/activity.ts";
import { isAdmin } from "#src/modules/admin/server/admin.ts";
import { issueSession, readCookie, SESSION_COOKIE, sessionCookieHeader, sessionNeedsRenewal, sessionSecret } from "#src/modules/account/server/session.ts";
import { isFromOtherSite, isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 80_000;
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

export async function GET(request: Request) {
  if (isFromOtherSite(request)) return json({ error: "Request rejected" }, 403);
  const service = historyService();
  const cookies = request.headers.get("cookie");
  // Also while the site keeps no history: the account page has more than that. Without a database nobody can be recognised.
  const session = endedSessions() ? await currentSession(cookies, "history-read") : { state: "out" as const };
  const nothing = { available: Boolean(service), signedIn: false, enabled: false, checks: [], chats: [] };
  if (session.state === "out") return json(nothing);
  // The history can still be switched off then, and that button has to name its account. The id stands in the cookie itself.
  if (session.state === "busy") return json({ error: "Too many requests", available: Boolean(service), id: signedTicket(cookies)?.id }, 429);
  if (session.state !== "in") return json({ error: "Sign-in unavailable" }, NOT_SIGNED_IN_STATUS[session.state]);
  const userId = session.ticket.id;
  try {
    const response = json({
      ...nothing, signedIn: true, id: userId, admin: isAdmin(userId) || undefined,
      ...(service && { avatar: await service.avatar(userId).catch(() => null) ?? undefined, ...await service.list(userId) }),
    });
    // Stay signed in until logging out: every visit renews the cookie. It stays the same sign-in, with the same number.
    const token = readCookie(cookies, SESSION_COOKIE)!;
    if (sessionNeedsRenewal(token, Date.now())) {
      response.headers.append("Set-Cookie", sessionCookieHeader(issueSession(session.ticket, Date.now(), sessionSecret()!), process.env.NODE_ENV === "production"));
    }
    return response;
  } catch {
    return json({ error: "History unavailable" }, 503);
  }
}

/** Everything that changes history: {action: "enable" | "disable" | "save" | "remove"}. */
export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return json({ error: "Request rejected" }, 403);
  const service = historyService();
  if (!service) return json({ error: "History unavailable" }, 503);
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(await readBoundedText(request, { maxBytes: MAX_BODY_BYTES, signal: request.signal }));
    if (!parsed || typeof parsed !== "object") return json({ error: "Invalid request" }, 400);
    body = parsed as Record<string, unknown>;
  } catch (error) {
    return error instanceof BodyTooLargeError ? json({ error: "Request too large" }, 413) : json({ error: "Invalid JSON" }, 400);
  }
  const { action, kind, id, data } = body;
  const session = await currentSession(request.headers.get("cookie"), action === "remove" || action === "disable" ? "history-delete" : "history-save");
  if (session.state !== "in") return json({ error: "Sign in first" }, NOT_SIGNED_IN_STATUS[session.state]);
  const userId = session.ticket.id;
  // The account page names the account it shows. Its buttons must not act on somebody who signed in since then.
  if (body.account !== undefined && body.account !== userId) return json({ error: "Another account" }, 409);
  try {
    if (action === "enable") {
      if (!await service.enable(userId)) return json({ error: "History is full" }, 507);
      recordAction(userId, "history-on");
    } else if (action === "disable") {
      await service.disable(userId);
      recordAction(userId, "history-off");
    } else if (action === "remove" && isHistoryKind(kind) && isHistoryId(id)) await service.remove(userId, kind, id);
    else if (action === "save" && isHistoryKind(kind)) {
      const result = await service.save(userId, kind, id, data);
      if (result === "invalid") return json({ error: "Invalid item" }, 400);
      if (result === "off") return json({ error: "History is off" }, 409);
    } else return json({ error: "Invalid request" }, 400);
    return json({ ok: true });
  } catch {
    return json({ error: "History unavailable" }, 503);
  }
}
