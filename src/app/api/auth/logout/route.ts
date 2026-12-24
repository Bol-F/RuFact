import { NextResponse } from "next/server";
import { isStrictSameOrigin } from "#src/platform/http/strict-origin.ts";
import { endSession, signedTicket } from "#src/modules/account/server/current-session.ts";
import { clearedSessionCookieHeader } from "#src/modules/account/server/session.ts";
import { endAdminSession } from "#src/modules/admin/server/admin.ts";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!isStrictSameOrigin(request)) return NextResponse.json({ error: "Запрос отклонён." }, { status: 403, headers });
  const cookies = request.headers.get("cookie");
  const adminCookie = await endAdminSession(cookies);
  // Ended on the server too, so that a copied cookie stops working. This browser is signed out even if the database is silent.
  const ticket = signedTicket(cookies);
  const ended = ticket === null || await endSession(ticket);
  if (!ended) console.error("A sign-out could not be stored, so copies of that cookie stay valid.");
  const response = NextResponse.json({ ok: true, ended }, { headers });
  response.headers.append("Set-Cookie", clearedSessionCookieHeader(process.env.NODE_ENV === "production"));
  if (adminCookie) response.headers.append("Set-Cookie", adminCookie);
  return response;
}
