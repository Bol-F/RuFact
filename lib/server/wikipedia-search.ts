import { createAbortScope } from "./abort-scope.ts";
import { readBoundedText } from "./bounded-text.ts";
import { cyrillicToLatin1995 } from "../verify/uz-script.ts";

// The web search does not return the pages of little-known Uzbek people, places and terms, so such a claim
// could only ever be "not confirmed". Uzbek Wikipedia's own search finds them. A page is a source like any
// other: the model still has to quote the passage that states the fact, and code still checks the quote.
const ENDPOINT = "https://uz.wikipedia.org/w/api.php";
const PAGE_URL = "https://uz.wikipedia.org/wiki/";
const DEFAULT_TIMEOUT_MS = 3_500;
const MAX_RESPONSE_BYTES = 64_000;
const MAX_PAGES = 2;
const MAX_WORDS = 12;
const MAX_TITLE_LENGTH = 240;
const MAX_CONTENT_LENGTH = 1_500;

type FetchImplementation = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface ReferencePage {
  title: string;
  url: string;
  content: string;
}

export interface ReferenceRequest {
  text: string;
  timeoutMs?: number;
  fetchImpl?: FetchImplementation;
  signal?: AbortSignal;
}

/**
 * The search words: the distinct longer words and the years of the text, joined with OR, so that the page
 * sharing the most of them ranks first even when one word of the claim is wrong. Cyrillic text is written
 * in Latin first, because the encyclopedia is.
 */
export function referenceQuery(text: string): string {
  const latin = cyrillicToLatin1995(text).replace(/[’‘ʼ`´']/gu, "ʻ");
  const words = (latin.match(/[\p{L}\p{N}ʻ]+/gu) ?? [])
    .map(word => word.replace(/^ʻ+|ʻ+$/gu, ""))
    .filter(word => word.length >= 4 || /^\d{3,4}$/u.test(word));
  return [...new Set(words)].slice(0, MAX_WORDS).join(" OR ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parsePages(payload: unknown): ReferencePage[] {
  const pages = isRecord(payload) && isRecord(payload.query) && Array.isArray(payload.query.pages) ? payload.query.pages : [];
  return pages
    .filter((page): page is Record<string, unknown> => isRecord(page) && typeof page.title === "string" && typeof page.extract === "string")
    .sort((a, b) => (typeof a.index === "number" ? a.index : 99) - (typeof b.index === "number" ? b.index : 99))
    .map(page => ({ title: (page.title as string).trim(), content: (page.extract as string).replace(/\s+/gu, " ").trim() }))
    .filter(page => page.title && page.title.length <= MAX_TITLE_LENGTH && page.content.length >= 40)
    .slice(0, MAX_PAGES)
    .map(page => ({
      title: `${page.title} — Vikipediya`,
      // Built here from the title: no address from the answer is ever used.
      url: PAGE_URL + encodeURIComponent(page.title.replace(/ /gu, "_")),
      content: page.content.slice(0, MAX_CONTENT_LENGTH),
    }));
}

/** Up to two encyclopedia pages for an Uzbek text. Any failure gives an empty list: it never fails a check. */
export async function requestReferencePages({
  text, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch, signal,
}: ReferenceRequest): Promise<ReferencePage[]> {
  const query = referenceQuery(text);
  if (!query) return [];
  const abortScope = createAbortScope(signal, timeoutMs);
  try {
    const url = new URL(ENDPOINT);
    url.search = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", generator: "search", gsrsearch: query,
      gsrlimit: String(MAX_PAGES), gsrnamespace: "0", prop: "extracts", exintro: "1", explaintext: "1",
      exlimit: String(MAX_PAGES), exchars: "1200",
    }).toString();
    const response = await fetchImpl(url.toString(), {
      method: "GET",
      // No cookie, no referrer and no visitor address: only the search words leave the server.
      headers: { Accept: "application/json", "User-Agent": "RuFact/1.0 (fact-checking service)" },
      cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
      signal: abortScope.signal,
    });
    if (!response.ok) return [];
    return parsePages(JSON.parse(await readBoundedText(response, { maxBytes: MAX_RESPONSE_BYTES, signal: abortScope.signal })));
  } catch {
    return [];
  } finally {
    abortScope.cleanup();
  }
}
