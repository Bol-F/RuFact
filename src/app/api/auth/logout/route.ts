import { NextResponse } from "next/server";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { clearedSessionCookieHeader } from "#src/modules/account/server/session.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const response = NextResponse.json({ ok: true }, { headers });
  response.headers.append("Set-Cookie", clearedSessionCookieHeader(process.env.NODE_ENV === "production"));
  return response;
}
