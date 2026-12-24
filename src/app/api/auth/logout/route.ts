import { NextResponse } from "next/server";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { currentSession, endedSessions } from "#src/modules/account/server/current-session.ts";
import { clearedSessionCookieHeader } from "#src/modules/account/server/session.ts";
import { endAdminSession } from "#src/modules/admin/server/admin.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const cookies = request.headers.get("cookie");
  const adminCookie = await endAdminSession(cookies);
  // Ended on the server too, so that a copied cookie stops working. The browser is signed out even if the database is silent.
  const session = await currentSession(cookies);
  if (session.state === "in") await endedSessions()?.end(session.ticket.number).catch(() => undefined);
  const response = NextResponse.json({ ok: true }, { headers });
  response.headers.append("Set-Cookie", clearedSessionCookieHeader(process.env.NODE_ENV === "production"));
  if (adminCookie) response.headers.append("Set-Cookie", adminCookie);
  return response;
}
