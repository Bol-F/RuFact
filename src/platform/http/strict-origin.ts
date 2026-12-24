type Sender = "same-origin" | "same-site";

/**
 * Whether a request comes from a page of this site. The name of the site is the one under which the visitor opened it, which the
 * proxy passes on in a header: `request.url` may hold the server's own name instead. Only a program that is no browser leaves
 * out both headers, and it could write anything into them, so a request without them passes here.
 */
export function isOwnOrigin(request: Request, senders: readonly Sender[] = ["same-origin", "same-site"]): boolean {
  const { headers } = request;
  const site = headers.get("sec-fetch-site");
  if (site && !senders.some(sender => sender === site)) return false;
  const origin = headers.get("origin");
  if (!origin) return true;
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!host || !URL.canParse(origin)) return false;
  const page = new URL(origin);
  // Anybody on the way can change a page that came unencrypted, so it is not our page once the site itself is encrypted.
  const scheme = headers.get("x-forwarded-proto")?.split(",", 1)[0].trim() || new URL(request.url).protocol.slice(0, -1);
  return page.host === host && !(page.protocol === "http:" && scheme === "https");
}

/** CSRF guard for cookie-authenticated, state-changing routes: the request must prove it is same-origin. */
export const isStrictSameOrigin = (request: Request): boolean =>
  Boolean(request.headers.get("origin")) && isOwnOrigin(request, ["same-origin"]);

/**
 * For reading with the session cookie. Browsers name no origin there, but they do say when another site opened the
 * address. Such a site must not be able to use up the visitor's daily limit by opening it again and again.
 * Safari before 16.4 does not say it. There, an address that is opened as a page asks for HTML, and our own pages never do.
 */
export function isFromOtherSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site ? site === "cross-site" || site === "same-site" : Boolean(request.headers.get("accept")?.includes("text/html"));
}
