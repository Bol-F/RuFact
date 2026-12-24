/** CSRF guard for cookie-authenticated, state-changing routes: the request must prove it is same-origin. */
export function isStrictSameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!host) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

/**
 * For reading with the session cookie. Browsers name no origin there, but they do say when another site opened the
 * address. Such a site must not be able to use up the visitor's daily limit by opening it again and again.
 * Safari before 16.4 does not say it. There, an address that is opened as a page asks for HTML, and our own pages never do.
 */
export function isFromOtherSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site ? site === "cross-site" || site === "same-site" : Boolean(request.headers.get("accept")?.includes("text/html"));
}
