import { NextResponse } from "next/server";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { clearedSessionCookieHeader } from "#src/modules/account/server/session.ts";
import { endAdminSession } from "#src/modules/admin/server/admin.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const adminCookie = await endAdminSession(request.headers.get("cookie"));
  const response = NextResponse.json({ ok: true }, { headers });
  response.headers.append("Set-Cookie", clearedSessionCookieHeader(process.env.NODE_ENV === "production"));
  if (adminCookie) response.headers.append("Set-Cookie", adminCookie);
  return response;
}
