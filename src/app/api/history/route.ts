import { NextResponse } from "next/server";
import { isHistoryId, isHistoryKind } from "#src/modules/account/domain/history-payload.ts";
import { BodyTooLargeError, readBoundedText } from "@/lib/server/bounded-text";
import { historyService, signedInUser } from "#src/modules/account/server/history.ts";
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
  const userId = signedInUser(request);
  const empty = { enabled: false, checks: [], chats: [] };
  if (!service || userId === null) return json({ available: Boolean(service), signedIn: false, ...empty });
  try {
    if (!await service.allow(userId, "read")) return json({ error: "Too many requests" }, 429);
    const response = json({
      available: true, signedIn: true, id: userId, admin: isAdmin(userId) || undefined,
      avatar: await service.avatar(userId).catch(() => null) ?? undefined, ...await service.list(userId),
    });
    // Stay signed in until logging out: every visit renews the cookie.
    const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE)!;
    if (sessionNeedsRenewal(token, Date.now())) {
      response.headers.append("Set-Cookie", sessionCookieHeader(issueSession(userId, Date.now(), sessionSecret()!), process.env.NODE_ENV === "production"));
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
  const userId = signedInUser(request);
  if (userId === null) return json({ error: "Sign in first" }, 401);
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(await readBoundedText(request, { maxBytes: MAX_BODY_BYTES, signal: request.signal }));
    if (!parsed || typeof parsed !== "object") return json({ error: "Invalid request" }, 400);
    body = parsed as Record<string, unknown>;
  } catch (error) {
    return error instanceof BodyTooLargeError ? json({ error: "Request too large" }, 413) : json({ error: "Invalid JSON" }, 400);
  }
  try {
    const { action, kind, id, data } = body;
    if (!await service.allow(userId, action === "remove" || action === "disable" ? "delete" : "save")) return json({ error: "Too many requests" }, 429);
    if (action === "enable") {
      if (!await service.enable(userId)) return json({ error: "History is full" }, 507);
    } else if (action === "disable") await service.disable(userId);
    else if (action === "remove" && isHistoryKind(kind) && isHistoryId(id)) await service.remove(userId, kind, id);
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
