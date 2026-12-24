// Gathers ownership evidence for one registry organization from its registered official pages.
//
// Used by scripts/registry-review.mjs. The output is a draft for two human reviewers: it holds quotations,
// URLs and dates, never a decision. Nothing at runtime loads it, and nothing here writes to data/registry.
// Page text is untrusted data. It is quoted, never interpreted, and a missing statement stays "not confirmed".
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REGISTRY_ENTRIES } from "#src/modules/sources/domain/registry/registry.generated.ts";
import { parseSourceUrl, pathHasPrefix } from "#src/modules/sources/domain/registry/resolve.ts";
import { GOV_UZ_LOCALES, isRegistryDate, STATE_BODY_KINDS } from "#src/modules/sources/domain/registry/types.ts";
import { looseKey, strictKey } from "#src/modules/language/domain/uz-script.ts";

export const EVIDENCE_DIR = fileURLToPath(new URL("../data/review/registry", import.meta.url));
export const NOT_CONFIRMED = "not confirmed";
/** The registered landing page, the page that links to it, and at most two pages the operator names. */
export const MAX_PAGES = 4;
const MAX_BYTES = 3_000_000;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 20_000;
const USER_AGENT = "Mozilla/5.0 (compatible; registry-review/1.0)";
const FOOTER_LINES = 40;

/** Messages are written here, so they are safe to print. */
export class EvidenceError extends Error {}

const ENTITIES = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", copy: "©", laquo: "«", raquo: "»",
  ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", ndash: "–", mdash: "—",
};

function decode(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/giu, (match, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? match;
    const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

// \p{C} holds control, bidirectional and other invisible characters: page text must not reorder a terminal.
function clean(text) {
  return decode(text).replace(/\s+/gu, " ").replace(/\p{C}/gu, "").trim();
}

function withoutCode(html) {
  return html.replace(/<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->/giu, " ");
}

/** The visible lines. The title is left out: it labels the page and must not pass for a line of its footer. */
export function pageLines(html) {
  return withoutCode(html).replace(/<title\b[\s\S]*?<\/title\s*>/giu, " ")
    .replace(/<\/?(?:p|div|li|ul|ol|br|h\d|td|tr|table|section|footer|header|nav|a|span)\b[^>]*>/giu, "\n")
    .replace(/<[^>]+>/gu, " ")
    .split("\n").map(clean).filter(Boolean);
}

function pageTitle(html) {
  return clean(/<title[^>]*>([\s\S]*?)<\/title>/iu.exec(html)?.[1] ?? "").slice(0, 300) || NOT_CONFIRMED;
}

function metaContent(html, name) {
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/giu)) {
    if (new RegExp(`(?:name|property)=["']${name}["']`, "iu").test(tag)) {
      const content = /\bcontent=(?:"([^"]*)"|'([^']*)')/iu.exec(tag);
      if (content) return clean(content[1] ?? content[2] ?? "");
    }
  }
  return "";
}

/** Links in the markup and in the JSON that gov.uz pages embed for their client code. */
function pageLinks(html, base) {
  const links = [];
  for (const match of html.matchAll(/\bhref\\?["']?\s*[=:]\s*\\?["']([^"'\\<>\s]+)/giu)) {
    try {
      links.push(new URL(decode(match[1]), base).href);
    } catch {
      // Not a link that a browser could open.
    }
  }
  return [...new Set(links)];
}

const OFFICIAL_SITE = /rasmiy (?:veb[- ]?)?sayt|расмий (?:веб[- ]?)?сайт|официальн\p{L}* (?:веб[- ]?)?сайт|official (?:web ?)?site/iu;
const RIGHTS = /barcha huquqlar\p{L}* (?:himoyalangan|himoya qilingan)|барча ҳуқуқлар\p{L}* (?:ҳимояланган|ҳимоя қилинган)|все права защищены|all rights reserved/giu;
const COPYRIGHT = /©|\(c\)/iu;

function bodyNamed(text, entry) {
  const key = looseKey(strictKey(text));
  return entry.aliasKeys.some((alias) => alias.length >= 6 && key.includes(alias));
}

/** Verbatim lines in which the page says whose site it is. A rights notice without a name says nothing. */
export function ownershipStatements(html, entry) {
  const found = [];
  const add = (kind, quote) => {
    if (quote && quote.length <= 300 && !found.some((item) => item.quote === quote)) {
      found.push({ kind, quote, namesRegisteredBody: bodyNamed(quote, entry) });
    }
  };
  const lines = pageLines(html);
  const names = new Set(Object.values(entry.names).filter(Boolean).map((name) => looseKey(strictKey(name))));
  const isName = (line) => names.has(looseKey(strictKey(line.replace(/[.\s]+$/u, ""))));
  lines.forEach((line, index) => {
    if (COPYRIGHT.test(line)) {
      const owner = line.replace(COPYRIGHT, "").replace(RIGHTS, "");
      if (/\p{L}{3}/u.test(owner)) add("copyright", line);
      else if (lines[index + 1] && isName(lines[index + 1])) add("copyright", `${line} ${lines[index + 1]}`);
    } else if (index >= lines.length - FOOTER_LINES && isName(line)) add("footer-name", line);
    else if (OFFICIAL_SITE.test(line) && line.length <= 160 && !/(?:…|\.\.\.)$/u.test(line) && bodyNamed(line, entry)) {
      add("official-site", line);
    }
  });
  const description = metaContent(html, "description");
  if (OFFICIAL_SITE.test(description) && bodyNamed(description, entry)) add("official-site", description);
  add("site-name", metaContent(html, "og:site_name"));
  return found.slice(0, 6);
}

function officialChannel(entry) {
  return entry.channels.find((channel) => channel.type === "domain" && channel.verification === "linked-from-official") ??
    entry.channels.find((channel) => channel.type === "domain");
}

function landingPage(channel) {
  const slash = channel.value.indexOf("/");
  return slash < 0 ? `https://${channel.value}/` : `https://${channel.host}/oz${channel.value.slice(slash)}`;
}

function belongsTo(url, channel) {
  const target = parseSourceUrl(url, { allowHttp: true });
  if (!target) return false;
  if (target.host !== channel.host) return channel.includeSubdomains && target.host.endsWith(`.${channel.host}`);
  if (!channel.pathPrefixes.length) return true;
  // The portal's registered sections leave out its own front page, /{locale}.
  const frontPage = !channel.value.includes("/") &&
    ["", ...GOV_UZ_LOCALES].includes(target.pathname.replace(/^\/|\/$/gu, ""));
  return frontPage || channel.pathPrefixes.some((prefix) => pathHasPrefix(target.pathname, prefix));
}

/** https pages on hosts registered to a state body. The rule covers redirects too. */
function readable(url, entries) {
  const target = parseSourceUrl(url);
  return target !== null && entries.some((entry) => STATE_BODY_KINDS.includes(entry.kind) && entry.channels.some((channel) =>
    channel.type === "domain" && channel.verification !== "unverified" &&
    (target.host === channel.host || (channel.includeSubdomains && target.host.endsWith(`.${channel.host}`)))));
}

async function readPage(url, { fetch, entries }) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!readable(current, entries)) throw new EvidenceError("redirected outside the registered official hosts");
    const response = await fetch(current, {
      redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { "user-agent": USER_AGENT, accept: "text/html" },
    });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      current = new URL(location, current).href;
      continue;
    }
    if (response.status !== 200) throw new EvidenceError(`HTTP ${response.status}`);
    if (!/^text\/html\b/iu.test(response.headers.get("content-type") ?? "")) throw new EvidenceError("not an HTML page");
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new EvidenceError("the page is too large");
      chunks.push(chunk);
    }
    return { finalUrl: current, html: Buffer.concat(chunks).toString("utf8") };
  }
  throw new EvidenceError("too many redirects");
}

function domainMention(html, channel) {
  const host = channel.host.replaceAll(".", "\\.");
  const pattern = new RegExp(`(?:https?://)?(?<![\\w.-])(?:${channel.includeSubdomains ? "(?:[a-z0-9-]+\\.)*" : "(?:www\\.)?"})${host}(?![\\w-]|\\.\\w)`, "iu");
  return pageLines(html).map((line) => pattern.exec(line)?.[0]).find(Boolean);
}

/**
 * Reads the registered landing page, the page recorded as linking to it, and any extra official pages.
 * One request at a time. `fetch` is passed in so tests never touch the network.
 */
export async function gatherEvidence(id, { today, fetch = globalThis.fetch, pages = [], entries = REGISTRY_ENTRIES }) {
  const entry = entries.find((candidate) => candidate.id === id);
  if (!entry || !STATE_BODY_KINDS.includes(entry.kind)) throw new EvidenceError("Unknown organization or not a state body.");
  if (!isRegistryDate(today)) throw new EvidenceError("A calendar date is required.");
  const channel = officialChannel(entry);
  if (!channel) throw new EvidenceError("The organization has no registered domain.");
  const landing = landingPage(channel);
  const urls = [...new Set([landing, channel.evidenceUrl, ...pages].filter(Boolean))];
  if (urls.length > MAX_PAGES) throw new EvidenceError(`At most ${MAX_PAGES} pages for one organization.`);
  if (!urls.every((url) => readable(url, entries))) {
    throw new EvidenceError("Only https pages on registered official hosts can be read.");
  }

  const record = {
    id,
    officialDomain: { value: channel.value, linkedFrom: [] },
    responsibleBody: NOT_CONFIRMED,
    ownershipStatements: [],
    taxId: NOT_CONFIRMED,
    pages: [],
    failedPages: [],
  };
  const taxIds = new Set();
  for (const url of urls) {
    let page;
    try {
      page = await readPage(url, { fetch, entries });
    } catch (error) {
      record.failedPages.push({ url, retrievedAt: today, reason: error instanceof EvidenceError ? error.message : "the request failed" });
      continue;
    }
    const { finalUrl, html } = page;
    record.pages.push({ url, finalUrl, retrievedAt: today, title: pageTitle(html) });
    if (belongsTo(finalUrl, channel)) {
      for (const statement of ownershipStatements(html, entry)) {
        if (!record.ownershipStatements.some((item) => item.quote === statement.quote)) {
          record.ownershipStatements.push({ url: finalUrl, ...statement });
        }
      }
      for (const [, tin] of html.matchAll(/\\?"tin\\?"\s*:\s*\\?"?(\d{9})(?!\d)/gu)) taxIds.add(tin);
    } else {
      // Only another official site can vouch for the domain. The site's links to itself prove nothing.
      const link = pageLinks(html, finalUrl).find((href) => belongsTo(href, channel));
      const target = link ?? domainMention(html, channel);
      if (target) record.officialDomain.linkedFrom.push({ url: finalUrl, kind: link ? "link" : "text-mention", target });
    }
  }
  if (!record.officialDomain.linkedFrom.length) record.officialDomain.linkedFrom = NOT_CONFIRMED;
  if (taxIds.size === 1) [record.taxId] = taxIds;
  // A page title or a site name only labels the site. It does not say who answers for it.
  for (const kind of ["copyright", "footer-name", "official-site"]) {
    const statement = record.ownershipStatements.find((item) => item.kind === kind);
    if (statement) {
      record.responsibleBody = statement;
      break;
    }
  }
  if (!record.ownershipStatements.length) record.ownershipStatements = NOT_CONFIRMED;
  return record;
}

const RECORD_KEYS = ["id", "officialDomain", "responsibleBody", "ownershipStatements", "taxId", "pages", "failedPages"];

/** Saved evidence may hold only the fields above, so a file can never carry a reviewer, a status or an approval. */
export function checkEvidence(record, entries = REGISTRY_ENTRIES) {
  const entry = entries.find((candidate) => candidate.id === record?.id);
  const listOf = (value) => (value === NOT_CONFIRMED ? [] : value);
  const datedPage = (page) => parseSourceUrl(page?.url) !== null && isRegistryDate(page.retrievedAt);
  if (!entry || Object.keys(record).sort().join() !== [...RECORD_KEYS].sort().join() ||
      Object.keys(record.officialDomain).sort().join() !== "linkedFrom,value" ||
      !entry.channels.some((channel) => channel.type === "domain" && channel.value === record.officialDomain.value) ||
      !Array.isArray(record.pages) || !record.pages.length || !record.pages.every(datedPage) ||
      !Array.isArray(record.failedPages) || !record.failedPages.every(datedPage) ||
      !listOf(record.officialDomain.linkedFrom).every((item) => parseSourceUrl(item.url)) ||
      !listOf(record.ownershipStatements).every((item) => parseSourceUrl(item.url) && item.quote?.trim())) {
    throw new EvidenceError("Invalid evidence file: gather it again.");
  }
  return record;
}

export function readEvidence(directory = EVIDENCE_DIR, entries = REGISTRY_ENTRIES) {
  let files;
  try {
    files = readdirSync(directory).filter((file) => file.endsWith(".json")).sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  return files.map((file) => {
    const record = checkEvidence(JSON.parse(readFileSync(path.join(directory, file), "utf8")), entries);
    if (file !== `${record.id}.json`) throw new EvidenceError("Invalid evidence file: the name must be the registry id.");
    return record;
  });
}
