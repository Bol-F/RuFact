import { NO_STORE as headers, ownJson, refuse } from "#src/platform/http/json-body.ts";
import type { AdminAccess } from "../application/admin-access.ts";

export interface AdminRequestDependencies {
  access: (cookieHeader: string | null) => Promise<AdminAccess>;
  /** Counts the request; false above the limit for this minute. */
  allow: (admin: number) => Promise<boolean>;
}

const MAX_BODY_BYTES = 4_000;

/**
 * The door of every admin route: who is asking, and what for, or the answer that refuses it. Whoever is not the admin gets
 * the answer of an address that does not exist, for any method.
 */
export async function adminRequest(request: Request, deps: AdminRequestDependencies): Promise<{ admin: number; body: Record<string, unknown> } | Response> {
  const access = await deps.access(request.headers.get("cookie"));
  if (access.state === "none") return new Response(null, { status: 404, headers });
  if (access.state === "confirm") return refuse("confirm", 401);
  if (access.state === "unavailable") return refuse("unavailable", 503);
  if (request.method !== "POST") return refuse("method", 405);
  const body = await ownJson(request, MAX_BODY_BYTES);
  if (body instanceof Response) return body;
  try {
    return await deps.allow(access.id) ? { admin: access.id, body } : refuse("limited", 429);
  } catch { return refuse("unavailable", 503); }
}
