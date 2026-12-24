import type { GeminiSource } from "../../domain/source-review.ts";
import { safeSourceHref } from "../../domain/claim-evidence.ts";

/** Host name without "www.", or null for a URL that must not become a link. */
export function sourceDomain(source: GeminiSource): string | null {
  const href = safeSourceHref(source);
  if (!href) return null;
  return new URL(href).hostname.replace(/^www\./u, "");
}

// In a text directive "-", "," and "&" are syntax, so they are always escaped.
function encodeDirectivePart(text: string) {
  return encodeURIComponent(text).replace(/-/gu, "%2D");
}

const MAX_WHOLE_WORDS = 8;
const EDGE_WORDS = 4;

/**
 * A link that asks the browser to scroll to and highlight the quoted passage
 * (URL text fragments). Browsers that do not support them, or pages whose text
 * has changed, simply open the page.
 */
export function quoteLink(source: GeminiSource, quote: string): string | null {
  const href = safeSourceHref(source);
  if (!href) return null;
  // The words are kept as they are, punctuation included: the browser compares
  // them with the page text, and the quote was taken from that text.
  const words = quote.trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return href;
  const directive = words.length <= MAX_WHOLE_WORDS
    ? encodeDirectivePart(words.join(" "))
    : `${encodeDirectivePart(words.slice(0, EDGE_WORDS).join(" "))},${encodeDirectivePart(words.slice(-EDGE_WORDS).join(" "))}`;
  // An existing fragment keeps working; the directive follows it, joining a
  // directive that is already there instead of starting a second one.
  const base = href.endsWith("#") ? href.slice(0, -1) : href;
  const hash = new URL(base).hash;
  const join = hash.includes(":~:") ? "&" : `${hash ? "" : "#"}:~:`;
  return `${base}${join}text=${directive}`;
}
