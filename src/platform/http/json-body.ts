import { BodyTooLargeError, readBoundedText } from "../../../lib/server/bounded-text.ts";
import { isStrictSameOrigin } from "./strict-origin.ts";

export const NO_STORE = { "Cache-Control": "private, no-store" } as const;
export const refuse = (error: string, status: number, more?: HeadersInit) => Response.json({ error }, { status, headers: { ...NO_STORE, ...Object.fromEntries(new Headers(more)) } });

/**
 * The JSON object of a request that changes something with a cookie, or the answer that refuses it. It has to come from the
 * site itself, say that it is JSON, and stay small.
 */
export async function ownJson(request: Request, maxBytes: number): Promise<Record<string, unknown> | Response> {
  if (!isStrictSameOrigin(request)) return refuse("rejected", 403);
  if (request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") return refuse("json", 415);
  try {
    const parsed: unknown = JSON.parse(await readBoundedText(request, { maxBytes, signal: request.signal }));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : refuse("invalid", 400);
  } catch (error) {
    return error instanceof BodyTooLargeError ? refuse("large", 413) : refuse("invalid", 400);
  }
}
