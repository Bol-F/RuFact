import { createAbortScope } from "#src/platform/http/abort-scope.ts";
import { readBoundedText } from "#src/platform/http/bounded-text.ts";
import { cyrillicToLatin1995 } from "#src/modules/language/domain/uz-script.ts";
import type { EvidenceProvider, FailureReason, Finding, Question } from "../application/evidence/provider.ts";

// The web search does not return the pages of little-known Uzbek people, places and terms, and for a plain
// fact ("the money of Uzbekistan is the tenge") it returns laws and news that never state it. Such a claim
// could only ever be "not confirmed". Uzbek Wikipedia is asked two ways at once: its own search over the
// words of the text, and the page named by a name in the text. A page is a source like any other: the model
// still has to quote the passage that states the fact, and code still checks the quote.
const ENDPOINT = "https://uz.wikipedia.org/w/api.php";
const PAGE_URL = "https://uz.wikipedia.org/wiki/";
const DEFAULT_TIMEOUT_MS = 3_500;
const MAX_RESPONSE_BYTES = 96_000;
const MAX_PAGES = 2;
const MAX_FOUND = 3;
const MAX_WORDS = 12;
const MAX_TITLES = 8;
const TITLE_SUFFIX = " — Vikipediya";
// The browser refuses a source title over 240 characters, and the suffix is part of the title.
const MAX_TITLE_LENGTH = 240 - TITLE_SUFFIX.length;
const MAX_WORD_LENGTH = 40;
const MAX_CONTENT_LENGTH = 1_500;
const MIN_CONTENT_LENGTH = 40;
// A first section shorter than this is often one line, or empty: the page is then read from its start.
const SHORT_OPENING = 300;

// Wikipedia's rate limits (2026): 10 requests a minute for a client that does not say who runs it, 200 for one
// whose User-Agent gives a contact address, and no more than 3 requests at once. A check makes 2 to 4. The
// contact address is the owner's to give (RUFACT_REFERENCE_CONTACT: the site's https address or an email);
// without it the lookup names nobody and stays in the small allowance.
const MAX_PAUSE_MS = 300_000;
const DEFAULT_PAUSE_MS = 60_000;

export function referenceUserAgent(contact: string | undefined = process.env.RUFACT_REFERENCE_CONTACT): string {
  const value = contact?.trim() ?? "";
  const address = /^https:\/\/[a-z0-9.-]+(?:\/[\w.~\/-]*)?$/iu.test(value) || /^[\w.+-]+@[a-z0-9.-]+\.[a-z]{2,}$/iu.test(value);
  return address && value.length <= 120 ? `RuFactBot/1.0 (${value})` : "reference-lookup-bot/1.0";
}

/** After "too many requests" the encyclopedia is not asked again until the time it named has passed. */
export const referencePause = { until: 0 };

// Only words of a claim leave for the encyclopedia. A link, an account name, an e-mail address and a long
// number (a phone, a card) are not such words, and neither is a "word" of hundreds of letters.
// A long number is nine digits or more, however they are grouped: two years ("1925-1930") stay.
const NOT_WORDS = /(?:https?:\/\/|www\.)\S{1,2000}|[^\s@]{1,64}@[^\s@]{1,255}|@\w{1,64}|(?:\d[\s().-]{0,2}){8,20}\d/giu;

/** The text as the encyclopedia writes it: Latin letters and one kind of apostrophe. */
function written(text: string): string {
  return cyrillicToLatin1995(text.replace(NOT_WORDS, " ")).replace(/[’‘ʼ`´']/gu, "ʻ");
}

function withoutApostrophesAround(word: string): string {
  let start = 0;
  let end = word.length;
  while (start < end && word[start] === "ʻ") start += 1;
  while (end > start && word[end - 1] === "ʻ") end -= 1;
  return word.slice(start, end);
}

const digitsIn = (word: string) => word.replace(/\D/gu, "").length;
/** A word of a claim: not longer than a word is, and a number only as long as a year. */
const plainWord = (word: string) => word.length <= MAX_WORD_LENGTH && digitsIn(word) <= 4;

/**
 * The search words: the distinct longer words and the years of the text, joined with OR, so that the page
 * sharing the most of them ranks first even when one word of the claim is wrong.
 */
export function referenceQuery(text: string): string {
  const words = (written(text).match(/[\p{L}\p{N}ʻ]+/gu) ?? [])
    .map(withoutApostrophesAround)
    .filter(word => plainWord(word) && (word.length >= 4 || /^\d{3,4}$/u.test(word)));
  return [...new Set(words)].slice(0, MAX_WORDS).join(" OR ");
}

// A name inside a sentence carries a case ending: "Oʻzbekistonning", "Toshkentda", "BMTga".
const ENDINGS = ["larining", "lardan", "larda", "larga", "larni", "ning", "dagi", "dan", "lar", "ga", "da", "ni"];

function withoutEnding(word: string): string | null {
  const ending = ENDINGS.find(candidate => word.endsWith(candidate) && word.length - candidate.length >= 3);
  return ending ? word.slice(0, -ending.length) : null;
}

/**
 * Page names to open directly: the capitalised words of the text, as written and without a case ending,
 * in the order they stand. The first word of a sentence is among them, and that is wanted: "Suv ..." opens
 * the page about water. A name that has no page costs nothing.
 */
export function referenceTitles(text: string): string[] {
  const titles: string[] = [];
  const add = (title: string | null) => {
    if (title && title.length >= 3 && title.length <= MAX_TITLE_LENGTH && !titles.includes(title)) titles.push(title);
  };
  const runs = written(text).match(/\p{Lu}[\p{L}\p{N}ʻ-]*(?: \p{Lu}[\p{L}\p{N}ʻ-]*){0,3}/gu) ?? [];
  for (const run of runs) {
    const words = run.split(" ");
    if (!words.every(plainWord)) continue;
    if (words.length > 1) {
      // "Amir Temur", then "Amir Temurning" without its ending.
      add(run);
      const last = withoutEnding(words[words.length - 1]);
      if (last) add([...words.slice(0, -1), last].join(" "));
    }
  }
  // Then each name alone: "Oʻzbekiston Xitoy va Eron" is three names, not one.
  for (const run of runs) for (const word of run.split(" ")) if (plainWord(word)) { add(withoutEnding(word)); add(word); }
  return titles.slice(0, MAX_TITLES);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

interface Found { title: string; content: string; rank: number }

const clean = (text: unknown) => (typeof text === "string" ? text.replace(/\s+/gu, " ").trim() : "");

function pagesOf(payload: unknown): Record<string, unknown>[] {
  const pages = isRecord(payload) && isRecord(payload.query) && Array.isArray(payload.query.pages) ? payload.query.pages : [];
  return pages.filter((page): page is Record<string, unknown> =>
    isRecord(page) && typeof page.title === "string" && clean(page.title).length > 0 && page.title.length <= MAX_TITLE_LENGTH &&
    page.missing !== true && page.invalid !== true &&
    // A list of pages that share a name states nothing.
    !(isRecord(page.pageprops) && "disambiguation" in page.pageprops));
}

/** Search results, in the order the encyclopedia ranked them. */
function searched(payload: unknown): Found[] {
  return pagesOf(payload)
    .map(page => ({ title: clean(page.title), content: clean(page.extract), rank: typeof page.index === "number" ? page.index : 99 }))
    .sort((a, b) => a.rank - b.rank);
}

/** Pages opened by name, in the order the names stand in the text. */
function named(payload: unknown, asked: readonly string[]): Found[] {
  const query = isRecord(payload) && isRecord(payload.query) ? payload.query : {};
  const renamed = new Map<string, string>();
  for (const list of [query.normalized, query.redirects]) {
    if (!Array.isArray(list)) continue;
    for (const item of list) if (isRecord(item) && typeof item.from === "string" && typeof item.to === "string") renamed.set(item.from, item.to);
  }
  // The answer may rename what was asked twice: a spelling made regular, then a redirect followed.
  const resolved = (title: string) => {
    let current = title;
    for (let step = 0; step < 3 && renamed.has(current); step += 1) current = renamed.get(current) as string;
    return current;
  };
  const order = new Map<string, number>();
  asked.forEach((title, at) => { const final = resolved(title); if (!order.has(final)) order.set(final, at); });
  return pagesOf(payload)
    .map(page => ({ title: clean(page.title), content: clean(page.extract), rank: order.get(page.title as string) ?? 99 }))
    .sort((a, b) => a.rank - b.rank);
}

/** Up to two encyclopedia pages for an Uzbek text. One failed request of two still gives the other's pages. */
async function findPages({ text, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = fetch, signal, now = Date.now }: Question): Promise<Finding> {
  const words = referenceQuery(text);
  const titles = referenceTitles(text);
  if (!words && !titles.length) return { status: "nothing" };
  if (now() < referencePause.until) return { status: "failed", reason: "rate-limited" };
  let failure: FailureReason | null = null;
  const userAgent = referenceUserAgent();
  const abortScope = createAbortScope(signal, timeoutMs);
  const ask = async (parameters: Record<string, string>): Promise<unknown> => {
    try {
      const url = new URL(ENDPOINT);
      url.search = new URLSearchParams({ action: "query", format: "json", formatversion: "2", explaintext: "1", ...parameters }).toString();
      const response = await fetchImpl(url.toString(), {
        method: "GET",
        // No cookie, no referrer and no visitor address: only the words and names of the text leave the server.
        headers: { Accept: "application/json", "User-Agent": userAgent },
        cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
        signal: abortScope.signal,
      });
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after"));
        const wait = Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : DEFAULT_PAUSE_MS;
        referencePause.until = Math.max(referencePause.until, now() + Math.min(wait, MAX_PAUSE_MS));
      }
      if (!response.ok) { failure = response.status === 429 ? "rate-limited" : "unreachable"; return null; }
      return JSON.parse(await readBoundedText(response, { maxBytes: MAX_RESPONSE_BYTES, signal: abortScope.signal }));
    } catch {
      failure = abortScope.signal.aborted ? "timeout" : "unreachable";
      return null;
    }
  };
  const opening = { prop: "extracts|pageprops", ppprop: "disambiguation", exintro: "1", exchars: "1200" };
  try {
    const [bySearch, byName] = await Promise.all([
      words ? ask({ ...opening, generator: "search", gsrsearch: words, gsrlimit: String(MAX_FOUND), gsrnamespace: "0", exlimit: String(MAX_FOUND) }) : null,
      titles.length ? ask({ ...opening, titles: titles.join("|"), redirects: "1", exlimit: String(MAX_TITLES) }) : null,
    ]);
    const found = searched(bySearch);
    const opened = named(byName, titles);
    // The best search result, then the first name that has a page, then whatever is left of either.
    const chosen: Found[] = [];
    for (const page of [found[0], opened[0], ...found.slice(1), ...opened.slice(1)]) {
      if (page && chosen.length < MAX_PAGES && !chosen.some(other => other.title === page.title)) chosen.push(page);
    }
    // A page that opens with one line, or with nothing before its first heading, is read from its start.
    await Promise.all(chosen.filter(page => page.content.length < SHORT_OPENING && now() >= referencePause.until).map(async page => {
      const [whole] = pagesOf(await ask({ prop: "extracts", titles: page.title, exlimit: "1", exchars: String(MAX_CONTENT_LENGTH) }));
      const content = clean(whole?.extract);
      if (content.length > page.content.length) page.content = content;
    }));
    const pages = chosen.filter(page => page.content.length >= MIN_CONTENT_LENGTH).map(page => ({
      title: `${page.title}${TITLE_SUFFIX}`,
      // Built here from the title: no address from the answer is ever used.
      url: PAGE_URL + encodeURIComponent(page.title.replace(/ /gu, "_")),
      content: page.content.slice(0, MAX_CONTENT_LENGTH),
    }));
    return pages.length ? { status: "found", pages } : failure ? { status: "failed", reason: failure } : { status: "nothing" };
  } finally {
    abortScope.cleanup();
  }
}

/** The Uzbek encyclopedia, for Uzbek text only. */
export const wikipediaProvider: EvidenceProvider = {
  id: "wikipedia", role: "reference",
  concerns: ({ language }) => language === "uz",
  find: question => question.language === "uz" ? findPages(question) : null,
};
