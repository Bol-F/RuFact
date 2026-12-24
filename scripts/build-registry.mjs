// Builds src/modules/sources/domain/registry/registry.generated.ts from data/registry/**/*.yaml.
//
//   npm run build:registry                                         write the module
//   node --experimental-strip-types scripts/build-registry.mjs --check   fail if the module is stale
//
// The YAML drafts are copied as they are. They are written in two forms: "prose" (national bodies: scopes and lineage
// may be free text) and "structured" (regional bodies, media, international: every channel names its method). This script
// owns their normalisation, the build checks and the alias keys. YAML is parsed with js-yaml's JSON schema, so dates
// remain raw strings until validated (no calendar rollover).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSON_SCHEMA, load } from "js-yaml";
import { acronymFormKey, isAcronymWord } from "#src/modules/sources/domain/registry/aliases.ts";
import { createResolver, pathHasPrefix } from "#src/modules/sources/domain/registry/resolve.ts";
import {
  CHANNEL_METHODS,
  CHANNEL_VERIFICATIONS,
  GOV_UZ_LOCALES,
  isRegistryDate,
  isTelegramChannelId,
  MIN_REVIEWERS,
  NO_AUTHORITY_KINDS,
  REGISTRY_CLAIM_TYPES,
  REGISTRY_KINDS,
  REGISTRY_TOPICS,
  REVIEW_STATUSES,
  STATE_BODY_KINDS,
  STATE_GROUP,
} from "#src/modules/sources/domain/registry/types.ts";
import { keyboardKey, keyedWords, looseKey, strictKey, surfaceKey } from "#src/modules/language/domain/uz-script.ts";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const REGISTRY_DIR = path.join(ROOT, "data", "registry");
export const OUTPUT_FILE = path.join(ROOT, "src", "modules", "sources", "domain", "registry", "registry.generated.ts");

/** Folder -> the form its drafts are written in. */
export const REGISTRY_FOLDERS = Object.freeze({
  national: "prose",
  regional: "structured",
  media: "structured",
  international: "structured",
});

/** The expected entry for a set of URLs, null = no match. The build fails when the resolver answers differently. */
export const RESOLVER_CASES = Object.freeze([
  ["https://gov.uz/oz/samarqand/news/view/1", "uz.sa.hokimiyat"],
  ["https://gov.uz/qr/karakalpakstan", "uz.qr.council-of-ministers"],
  ["https://gov.uz/ru/samarqandshahar/news", null],
  ["https://gov.uz/oz/toshvil/pages/x", "uz.to.hokimiyat"],
  ["https://gov.uz/oz/mintrans/news", "uz.mintrans"],
  ["https://tashkent.uz/uz/about/press", "uz.tk.hokimiyat"],
  ["https://mirobod.tashkent.uz/", null],
  ["https://opendata.tashkent.uz/ozs/data/17", "uz.tk.hokimiyat"],
  ["https://uzbekistan.un.org/en/123", "intl.un.uzbekistan"],
  ["https://news.un.org/ru/story/1", "intl.un"],
  ["https://www.bbc.com/uzbek/articles/abc", "media.bbc.uzbek"],
  ["https://www.bbc.co.uk/uzbek/uzbekistan", "media.bbc.uzbek"],
  ["https://www.bbc.com/russian/articles/abc", null],
  ["https://www.bbc.com/uzbekistan-fake", null],
  ["https://m.kun.uz/news/1", "media.uz.kun"],
  ["https://www.ozodlik.org/a/1.html", null],
  ["https://oz.sputniknews.uz/20261201/x.html", "media.ru.sputnik-uzbekistan"],
  ["https://sputniknews.ru/x", null],
  ["https://api.worldbank.org/v2/country/UZB", "intl.worldbank"],
  ["https://uza.uz/oz/politics/x", "uz.uza"],
  ["https://gov.uz.evil.example/oz/samarqand", null],
  ["https://evil.example/?u=https://gov.uz/oz/samarqand", null],
]);

/** Scope cases: the structured form and the regex form must agree (soliq yes, the rest no). */
export const SCOPE_CASES = Object.freeze([
  ["https://gov.uz/soliq", "uz.soliq"],
  ["https://gov.uz/qr/soliq/news", "uz.soliq"],
  ["https://gov.uz/soliqx", null],
  ["https://gov.uz/oz/mintransport", null],
  ["https://gov.uz/oz/news/mintrans", "uz.gov"],
  ["https://gov.uz.evil.example/oz/mintrans", null],
]);

const ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/u;
const HOST_LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/u;
const JURISDICTION = /^(?:UZ(?:-[A-Z]{2})?|INT|[A-Z]{2})$/u;
const GROUP_PATTERN = /^grp\.[a-z0-9]+(?:[.-][a-z0-9]+)*$/u;
const TELEGRAM_USERNAME = /^@[A-Za-z0-9_]{4,32}$/u;
const TELEGRAM_INVITE = /^https:\/\/t\.me\/\+[A-Za-z0-9_-]+$/u;
const PATH_PREFIX = /^(?:\/[A-Za-z0-9._~-]+)+$/u;
const NAME_KEYS = ["uz-latn", "uz-cyrl", "ru", "en"];
const EXTRA_NAME_KEYS = ["kaa"];
const GOV_UZ_SCOPE_REGEX = /^\^https\?:\/\/\(www\\\.\)\?gov\\\.uz\/\(\(oz\|uz\|ru\|en\)\/\)\?([a-z0-9_-]+)\(\/\|\\\?\|#\|\$\)$/u;
const GOV_UZ_ROOT_PROSE = "Root sections only (";
const ACRONYM = /^\p{Lu}{2,5}$/u;

export class RegistryBuildError extends Error {
  constructor(problems) {
    super(`Registry build failed:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    this.name = "RegistryBuildError";
    this.problems = problems;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);
}

function isoDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    if (value.getUTCHours() || value.getUTCMinutes() || value.getUTCSeconds() || value.getUTCMilliseconds()) return null;
    return value.toISOString().slice(0, 10);
  }
  return isRegistryDate(value) ? value : null;
}

function isHttpsUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && validHost(url.hostname);
  } catch {
    return false;
  }
}

function validHost(host) {
  return host.length <= 253 && host.includes(".") && host.split(".").every((label) => HOST_LABEL.test(label));
}

function stripWww(host) {
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** Same rule as resolve.ts, applied to one channel: does this URL fall inside the channel's scope? */
function structuredScopeMatches(host, pathPrefixes, url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password || parsed.port) return false;
  if (stripWww(parsed.hostname.toLowerCase()) !== host) return false;
  return pathPrefixes.some((prefix) => pathHasPrefix(parsed.pathname || "/", prefix));
}

/** URLs on which a channel's regex scope and its structured scope must agree. */
function scopeProbeUrls(host, pathPrefixes) {
  const urls = new Set([...RESOLVER_CASES, ...SCOPE_CASES].map(([url]) => url));
  for (const prefix of pathPrefixes) {
    for (const origin of [`https://${host}`, `https://www.${host}`, `http://${host}`]) {
      for (const tail of ["", "/", "/x/y", "x", "-fake", "?q=1", "#top", "/?u=https://evil.example"]) {
        urls.add(`${origin}${prefix}${tail}`);
      }
      urls.add(`${origin}/zz${prefix}`);
    }
    urls.add(`https://${host}.evil.example${prefix}`);
    urls.add(`https://evil.example/?u=https://${host}${prefix}`);
  }
  return [...urls];
}

function compareScopes(problems, where, regexSource, host, pathPrefixes) {
  let regex;
  try {
    regex = new RegExp(regexSource, "u");
  } catch (error) {
    problems.push(`${where}: path_scope is not a valid regular expression (${error.message})`);
    return;
  }
  for (const url of scopeProbeUrls(host, pathPrefixes)) {
    // The regex form accepts http too; the structured form compares host and path only.
    const viaRegex = regex.test(url);
    const viaStructure = structuredScopeMatches(host, pathPrefixes, url);
    if (viaRegex !== viaStructure) {
      problems.push(`${where}: path_scope and structured match disagree on ${url}`);
    }
  }
}

function govUzPrefixes(slug) {
  return [`/${slug}`, ...GOV_UZ_LOCALES.map((locale) => `/${locale}/${slug}`)];
}

function readNames(problems, where, raw) {
  if (!isPlainObject(raw)) {
    problems.push(`${where}: names must be a mapping`);
    return { names: { "uz-latn": null, "uz-cyrl": null, ru: null, en: null }, all: [] };
  }
  const names = {};
  const all = [];
  for (const key of Object.keys(raw)) {
    if (!NAME_KEYS.includes(key) && !EXTRA_NAME_KEYS.includes(key)) problems.push(`${where}: unknown name key ${key}`);
  }
  for (const key of [...NAME_KEYS, ...EXTRA_NAME_KEYS]) {
    const value = raw[key] ?? null;
    if (value !== null && (typeof value !== "string" || !value.trim())) {
      problems.push(`${where}: names.${key} must be a non-empty string or null`);
      continue;
    }
    if (NAME_KEYS.includes(key)) names[key] = value;
    if (value) all.push(value);
  }
  if (!all.length) problems.push(`${where}: every name is null`);
  return { names, all };
}

function readTopics(problems, where, field, list, { allowEmpty }) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) {
    problems.push(`${where}: ${field} must be a list`);
    return [];
  }
  const out = [];
  for (const item of list) {
    if (!isPlainObject(item) || !REGISTRY_TOPICS.includes(item.topic)) {
      problems.push(`${where}: ${field} has an unknown topic ${JSON.stringify(item?.topic)}`);
      continue;
    }
    const claimTypes = item.claim_types;
    if (!Array.isArray(claimTypes) || (!allowEmpty && !claimTypes.length)) {
      problems.push(`${where}: ${field}.${item.topic} needs claim_types`);
      continue;
    }
    const bad = claimTypes.filter((claimType) => !REGISTRY_CLAIM_TYPES.includes(claimType));
    if (bad.length) problems.push(`${where}: ${field}.${item.topic} has unknown claim types ${bad.join(", ")}`);
    out.push({ topic: item.topic, claimTypes: claimTypes.filter((claimType) => REGISTRY_CLAIM_TYPES.includes(claimType)) });
  }
  return out;
}

function readDomainScope(problems, where, channel, dialect) {
  const value = String(channel.value);
  const slash = value.indexOf("/");
  const rawHost = slash < 0 ? value : value.slice(0, slash);
  const valuePath = slash < 0 ? "" : value.slice(slash).replace(/\/+$/u, "");
  if (rawHost !== rawHost.toLowerCase() || !validHost(rawHost)) {
    problems.push(`${where}: host ${JSON.stringify(rawHost)} must be lower-case ASCII (punycode)`);
  }
  const host = stripWww(rawHost.toLowerCase());
  const includeSubdomains = channel.include_subdomains ?? false;
  if (typeof includeSubdomains !== "boolean") problems.push(`${where}: include_subdomains must be a boolean`);
  let pathPrefixes = [];
  const scope = channel.path_scope;
  if (channel.match !== undefined) {
    const match = channel.match;
    if (!isPlainObject(match) || match.segment_boundary !== true || !Array.isArray(match.path_prefixes)) {
      problems.push(`${where}: match needs host, path_prefixes and segment_boundary: true`);
    } else {
      if (match.host !== host) problems.push(`${where}: match.host ${match.host} differs from ${host}`);
      pathPrefixes = match.path_prefixes.map(String);
    }
    if (typeof scope === "string") compareScopes(problems, where, scope, host, pathPrefixes);
    else problems.push(`${where}: a match block needs its path_scope regex`);
  } else if (typeof scope === "string" && scope.startsWith("^")) {
    const slug = GOV_UZ_SCOPE_REGEX.exec(scope)?.[1];
    if (!slug || host !== "gov.uz") {
      problems.push(`${where}: unsupported path_scope ${JSON.stringify(scope)}`);
    } else {
      pathPrefixes = govUzPrefixes(slug);
      // Drafts of national bodies lack the qr locale: compare with the regex completed by qr.
      compareScopes(problems, where, scope.replace("(oz|uz|ru|en)", "(oz|uz|ru|en|qr)"), host, pathPrefixes);
    }
  } else if (typeof scope === "string" && scope.startsWith(GOV_UZ_ROOT_PROSE) && host === "gov.uz") {
    const sections = [...scope.matchAll(/\/\{locale\}\/([a-z_]+)/gu)].map((m) => m[1]);
    if (!sections.length) problems.push(`${where}: no root sections in path_scope`);
    pathPrefixes = sections.flatMap(govUzPrefixes);
  } else if (scope !== undefined) {
    problems.push(`${where}: unsupported path_scope ${JSON.stringify(scope)}`);
  }
  if (dialect === "structured" && scope !== undefined && channel.match === undefined) {
    problems.push(`${where}: scoped domain without a structured match block`);
  }
  for (const prefix of pathPrefixes) {
    if (!PATH_PREFIX.test(prefix)) problems.push(`${where}: invalid path prefix ${JSON.stringify(prefix)}`);
  }
  if (valuePath && !pathPrefixes.includes(valuePath)) {
    problems.push(`${where}: value path ${valuePath} has no matching path scope`);
  }
  if (pathPrefixes.length && includeSubdomains === true) {
    problems.push(`${where}: include_subdomains cannot be combined with a path scope`);
  }
  return { host, pathPrefixes: [...new Set(pathPrefixes)], includeSubdomains: includeSubdomains === true };
}

function readChannel(problems, where, channel, dialect) {
  if (!isPlainObject(channel)) {
    problems.push(`${where}: channel must be a mapping`);
    return null;
  }
  const rawType = channel.type;
  const value = channel.value;
  if (typeof value !== "string" || !value.trim()) problems.push(`${where}: value must be a non-empty string`);
  if (!CHANNEL_VERIFICATIONS.includes(channel.verification)) {
    problems.push(`${where}: unknown verification ${JSON.stringify(channel.verification)}`);
  }
  if (channel.official !== undefined && typeof channel.official !== "boolean") {
    problems.push(`${where}: official must be a boolean`);
  }
  if (channel.official === true && channel.verification !== "linked-from-official") {
    problems.push(`${where}: official channels require linked-from-official verification`);
  }
  let method = null;
  if (channel.method !== undefined) {
    if (!(channel.method in CHANNEL_METHODS)) problems.push(`${where}: unknown method ${JSON.stringify(channel.method)}`);
    else if (CHANNEL_METHODS[channel.method] !== channel.verification) {
      problems.push(`${where}: method ${channel.method} does not support verification ${channel.verification}`);
    } else method = channel.method;
  } else if (dialect === "structured") {
    problems.push(`${where}: channel without method`);
  }
  const evidenceUrl = channel.evidence_url ?? null;
  if (evidenceUrl === null ? channel.verification !== "unverified" : !isHttpsUrl(evidenceUrl)) {
    problems.push(`${where}: evidence_url must be an https URL (null only on unverified channels)`);
  }
  const checkedAt = isoDate(channel.checked_at);
  if (!checkedAt) problems.push(`${where}: checked_at must be a date (YYYY-MM-DD)`);
  const peer = channel.telegram_peer_id ?? null;
  const verifiedAt = isoDate(channel.peer_id_verified_at);
  if (peer !== null) {
    if (rawType !== "telegram" || channel.verification !== "linked-from-official") {
      problems.push(`${where}: a Telegram pin requires a linked-from-official public handle`);
    }
    if (!isTelegramChannelId(peer)) problems.push(`${where}: telegram_peer_id must be a negative integer of at most 52 bits`);
    if (!verifiedAt) problems.push(`${where}: a Telegram pin requires peer_id_verified_at`);
  } else if (channel.peer_id_verified_at != null) {
    problems.push(`${where}: peer_id_verified_at requires telegram_peer_id`);
  }
  const common = {
    verification: channel.verification,
    method,
    evidenceUrl,
    checkedAt: checkedAt ?? "",
    telegramPeerId: isTelegramChannelId(peer) ? peer : null,
    peerIdVerifiedAt: verifiedAt,
  };
  if (rawType === "domain") {
    const scope = readDomainScope(problems, where, channel, dialect);
    return { type: "domain", value, ...scope, ...common };
  }
  if (rawType === "api") {
    if (!isHttpsUrl(value)) {
      problems.push(`${where}: api value must be an https URL`);
      return null;
    }
    const host = stripWww(new URL(value).hostname.toLowerCase());
    if (!validHost(host)) problems.push(`${where}: api host ${host} is not lower-case ASCII`);
    return { type: "api", value, host, pathPrefixes: [], includeSubdomains: false, ...common };
  }
  if (rawType === "telegram" || rawType === "telegram_invite") {
    const valid = rawType === "telegram" ? TELEGRAM_USERNAME.test(value) : TELEGRAM_INVITE.test(value);
    if (!valid) problems.push(`${where}: invalid ${rawType} value ${JSON.stringify(value)}`);
    // Invite links are retained as metadata, never eligible for a verified public-channel pin.
    return { type: "telegram", value, host: null, pathPrefixes: [], includeSubdomains: false, ...common };
  }
  problems.push(`${where}: unknown channel type ${JSON.stringify(rawType)}`);
  return null;
}

function publisherKeyOf(publisher) {
  if (!isPlainObject(publisher) || typeof publisher.name !== "string") return null;
  const cleaned = publisher.name
    .replace(/\([^)]*\)|\[[^\]]*\]/gu, " ")
    .replace(/[«»"“”„]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  if (!cleaned || /^not stated\b/iu.test(cleaned)) return null;
  return looseKey(strictKey(cleaned));
}

/** A name of several words with an acronym the strict key transliterates by context (ЦБ in «ЦБ РУз»). */
function hasContextAcronym(name) {
  const words = keyedWords(name);
  return words.length > 1 && words.some((word) => ACRONYM.test(word.text) && surfaceKey(word.text) !== looseKey(strictKey(word.text)));
}

function sortedUnique(values) {
  return [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function readReview(problems, where, raw, channels) {
  const review = raw === undefined ? { status: "unreviewed" } : raw;
  const status = review?.status;
  if (!isPlainObject(review) || !REVIEW_STATUSES.includes(status)) {
    problems.push(`${where}: unknown review status ${JSON.stringify(status)}`);
  }
  const names = review?.reviewers ?? [];
  const reviewers = [];
  if (!Array.isArray(names) || names.some((name) => typeof name !== "string" || !name.trim())) {
    problems.push(`${where}: review.reviewers must be a list of nonempty reviewer names`);
  } else {
    for (const name of names) reviewers.push(name.normalize("NFKC").trim().replace(/\s+/gu, " "));
  }
  const distinct = new Set(reviewers.map((name) => name.toLowerCase())).size;
  if (distinct !== reviewers.length) problems.push(`${where}: review.reviewers must be distinct`);
  if (status === "reviewed" && distinct < MIN_REVIEWERS) {
    problems.push(`${where}: a reviewed entry needs two reviewers (decision D5)`);
  }
  const reviewedAt = isoDate(review?.reviewed_at);
  const expiresAt = isoDate(review?.expires_at);
  if (!reviewedAt && (status === "reviewed" || review?.reviewed_at != null)) {
    problems.push(`${where}: invalid or missing review.reviewed_at`);
  }
  if (!expiresAt && (status === "reviewed" || review?.expires_at != null)) {
    problems.push(`${where}: invalid or missing review.expires_at`);
  }
  if (expiresAt && (!reviewedAt || reviewedAt >= expiresAt)) {
    problems.push(`${where}: review.expires_at must be after review.reviewed_at`);
  }
  if (status === "reviewed" && reviewedAt && channels.some((channel) =>
    channel.checkedAt > reviewedAt || (channel.peerIdVerifiedAt && channel.peerIdVerifiedAt > reviewedAt)
  )) {
    problems.push(`${where}: channel checks and Telegram pins require a subsequent review`);
  }
  const evidence = [];
  const items = review?.evidence ?? [];
  if (!Array.isArray(items) || (status === "reviewed" && !items.length)) {
    problems.push(`${where}: a reviewed entry requires a nonempty review.evidence list`);
  } else {
    for (const item of items) {
      const retrievedAt = isoDate(item?.retrieved_at);
      if (!isPlainObject(item) || !isHttpsUrl(item.url) || !retrievedAt ||
          (reviewedAt && retrievedAt > reviewedAt) || typeof item.note !== "string" || !item.note.trim()) {
        problems.push(`${where}: review.evidence needs https url, retrieved_at on or before review, and note`);
      } else {
        evidence.push({ url: item.url, retrievedAt, note: item.note.trim() });
      }
    }
  }
  return { status, reviewers, reviewedAt, expiresAt, evidence };
}

function readRelations(problems, where, values = []) {
  if (!Array.isArray(values) || values.some((id) => typeof id !== "string" || !ID_PATTERN.test(id))) {
    problems.push(`${where} must be a list of registry ids`);
    return [];
  }
  return sortedUnique(values);
}

// A single declaration in either direction is enough. Strict date order also rules out cycles.
function linkLineage(problems, ids) {
  const connect = (from, to) => {
    const previous = ids.get(from);
    const next = ids.get(to);
    if (!previous || !next || from === to) {
      problems.push(`invalid predecessor/successor pair ${from} -> ${to}`);
    } else if (!previous.validTo || !next.validFrom || previous.validTo >= next.validFrom) {
      problems.push(`${from} -> ${to}: overlapping or incomplete successor validity`);
    } else {
      if (!previous.successors.includes(to)) previous.successors.push(to);
      if (!next.predecessors.includes(from)) next.predecessors.push(from);
    }
  };
  for (const entry of ids.values()) {
    for (const id of entry.predecessors) connect(id, entry.id);
    for (const id of entry.successors) connect(entry.id, id);
  }
  for (const entry of ids.values()) {
    entry.predecessors.sort();
    entry.successors.sort();
  }
}

function normalizeEntry(problems, source) {
  const { raw, folder, file } = source;
  const dialect = REGISTRY_FOLDERS[folder];
  const where = `${folder}/${file}`;
  if (!dialect) {
    problems.push(`${where}: unknown registry folder`);
    return null;
  }
  if (!isPlainObject(raw)) {
    problems.push(`${where}: the document must be a mapping`);
    return null;
  }
  const id = raw.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) problems.push(`${where}: invalid id ${JSON.stringify(id)}`);
  if (file && `${id}.yaml` !== file) problems.push(`${where}: id ${id} does not match the file name`);
  if (!REGISTRY_KINDS.includes(raw.kind)) problems.push(`${where}: unknown kind ${JSON.stringify(raw.kind)}`);
  const { names, all: nameValues } = readNames(problems, where, raw.names);
  const aliases = raw.aliases ?? [];
  if (!Array.isArray(aliases) || aliases.some((alias) => typeof alias !== "string" || !alias.trim())) {
    problems.push(`${where}: aliases must be a list of non-empty strings`);
  }
  const aliasList = Array.isArray(aliases) ? aliases.filter((alias) => typeof alias === "string" && alias.trim()) : [];
  if (typeof raw.jurisdiction !== "string" || !JURISDICTION.test(raw.jurisdiction)) {
    problems.push(`${where}: invalid jurisdiction ${JSON.stringify(raw.jurisdiction)}`);
  }
  const authority = readTopics(problems, where, "authority", raw.authority, { allowEmpty: false });
  const secondary = readTopics(problems, where, "secondary_topics", raw.secondary_topics, { allowEmpty: true });
  if (NO_AUTHORITY_KINDS.includes(raw.kind) && (authority.length || secondary.length)) {
    problems.push(`${where}: ${raw.kind} entries carry no authority`);
  }
  if (!Array.isArray(raw.channels) || !raw.channels.length) problems.push(`${where}: channels must be a non-empty list`);
  const channels = (Array.isArray(raw.channels) ? raw.channels : [])
    .map((channel, index) => readChannel(problems, `${where} channel ${index + 1}`, channel, dialect))
    .filter(Boolean);
  const legacyDomains = [];
  for (const legacy of raw.legacy_domains ?? []) {
    const value = typeof legacy === "string" ? legacy : legacy?.value;
    if (typeof value !== "string" || value !== value.toLowerCase() || !validHost(value)) {
      problems.push(`${where}: invalid legacy domain ${JSON.stringify(value)}`);
      continue;
    }
    legacyDomains.push(stripWww(value));
  }
  const validFrom = raw.valid_from == null ? null : isoDate(raw.valid_from);
  const validTo = raw.valid_to == null ? null : isoDate(raw.valid_to);
  if (raw.valid_from != null && !validFrom) problems.push(`${where}: valid_from must be a date`);
  if (raw.valid_to != null && !validTo) problems.push(`${where}: valid_to must be a date`);

  if (validFrom && validTo && validTo < validFrom) problems.push(`${where}: valid_to precedes valid_from`);
  const review = readReview(problems, where, raw.review, channels);
  // The singular "predecessor" contains free-form research notes about former names.
  // Only explicit registry ids in the plural fields can establish a verified lineage.
  const predecessors = readRelations(problems, `${where} predecessors`, raw.predecessors);
  const successors = readRelations(problems, `${where} successors`, raw.successors);

  let independenceGroup = null;
  if (raw.independence_group !== undefined && raw.independence_group !== null) {
    if (typeof raw.independence_group !== "string" || !GROUP_PATTERN.test(raw.independence_group)) {
      problems.push(`${where}: invalid independence_group ${JSON.stringify(raw.independence_group)}`);
    } else independenceGroup = raw.independence_group;
  } else if (dialect === "prose" && (STATE_BODY_KINDS.includes(raw.kind) || raw.kind === "state_media")) {
    independenceGroup = STATE_GROUP;
  }

  const policy = raw.match_policy ?? {};
  const bareNameMatching = policy.bare_name_matching ?? true;
  if (typeof bareNameMatching !== "boolean") problems.push(`${where}: match_policy.bare_name_matching must be a boolean`);
  const explicitCaseSensitive = policy.case_sensitive_aliases ?? [];
  if (!Array.isArray(explicitCaseSensitive) || explicitCaseSensitive.some((alias) => typeof alias !== "string")) {
    problems.push(`${where}: match_policy.case_sensitive_aliases must be a list of strings`);
  }
  const allNames = [...nameValues, ...aliasList];
  // Acronyms (2–5 upper-case letters) match only in upper case and letter by letter (surfaceKey): CBU, ЦБ, WHO,
  // ВОЗ. So does a longer name with an acronym that the strict key transliterates by context: ЦБ in «ЦБ РУз»,
  // whose loose key "sb ruz" would also take «СБ РУз».
  const acronyms = allNames.filter((name) => ACRONYM.test(name));
  const acronymPhrases = allNames.filter((name) => !ACRONYM.test(name) && hasContextAcronym(name));
  const caseSensitiveAliases = [
    ...new Set([...(Array.isArray(explicitCaseSensitive) ? explicitCaseSensitive : []), ...acronyms, ...acronymPhrases]),
  ];

  return {
    entry: {
      id,
      kind: raw.kind,
      names,
      aliasKeys: [],
      keyboardAliasKeys: [],
      matchPolicy: { bareNameMatching: bareNameMatching !== false, caseSensitiveAliases },
      jurisdiction: raw.jurisdiction,
      authority,
      secondaryTopics: [...new Set(secondary.map((item) => item.topic))],
      channels,
      legacyDomains: [...new Set(legacyDomains)],
      independenceGroup,
      publisherKey: publisherKeyOf(raw.publisher),
      validFrom,
      validTo,
      predecessors,
      successors,
      review,
    },
    rawChannels: Array.isArray(raw.channels) ? raw.channels : [],
    allNames,
  };
}

/** Builds the normalised registry from parsed YAML documents: { raw, folder, file }[]. */
export function buildRegistry(sources) {
  const problems = [];
  const warnings = [];
  const normalized = sources.map((source) => normalizeEntry(problems, source)).filter(Boolean);

  const ids = new Map();
  for (const { entry } of normalized) {
    if (ids.has(entry.id)) problems.push(`duplicate id ${entry.id}`);
    ids.set(entry.id, entry);
  }
  linkLineage(problems, ids);

  // UNIQUE(channel type, value) 169 keys over the 81 drafts.
  const channelOwners = new Map();
  const peerOwners = new Map();
  for (const { entry, rawChannels } of normalized) {
    for (const { telegramPeerId } of entry.channels) {
      if (telegramPeerId === null) continue;
      const previous = peerOwners.get(telegramPeerId);
      if (previous) problems.push(`duplicate Telegram peer id on ${previous} and ${entry.id}`);
      peerOwners.set(telegramPeerId, entry.id);
    }
    for (const channel of rawChannels) {
      if (!isPlainObject(channel) || typeof channel.value !== "string") continue;
      const key = `${channel.type} ${channel.value.toLowerCase().replace(/^@/u, "")}`;
      const owner = channelOwners.get(key);
      if (owner && owner !== entry.id) problems.push(`channel ${channel.type} ${channel.value} belongs to ${owner} and ${entry.id}`);
      if (!owner) channelOwners.set(key, entry.id);
      else if (owner === entry.id) problems.push(`${entry.id}: duplicate channel ${channel.type} ${channel.value}`);
    }
  }

  // gov.uz root sections must never shadow a registered gov.uz/<slug> site.
  const slugs = new Set();
  const rootSections = new Set();
  for (const { entry } of normalized) {
    for (const channel of entry.channels) {
      if (channel.type !== "domain" || channel.host !== "gov.uz") continue;
      const firstSegments = channel.pathPrefixes.map((prefix) => prefix.split("/").filter(Boolean).at(-1));
      for (const segment of firstSegments) (entry.id === "uz.gov" ? rootSections : slugs).add(segment);
    }
  }
  for (const section of rootSections) {
    if (slugs.has(section)) problems.push(`gov.uz root section /${section} is also a registered sub-site slug`);
  }

  // Alias keys: loose collisions between entries fail the build; keyboard collisions drop the key. A loose key
  // claimed only by case-sensitive aliases (ЦБ and SB are both "sb") is no collision: those are matched on
  // acronymFormKey, and checked on that key below.
  const looseOwners = new Map();
  const plainLooseOwners = new Map();
  const keyboardOwners = new Map();
  let namesAndAliases = 0;
  const keysById = new Map();
  for (const { entry, allNames } of normalized) {
    const caseSensitive = new Set(entry.matchPolicy.caseSensitiveAliases);
    const loose = new Set();
    const plainLoose = new Set();
    const keyboard = new Set();
    for (const name of allNames) {
      namesAndAliases += 1;
      const strict = strictKey(name);
      loose.add(looseKey(strict));
      if (!caseSensitive.has(name)) plainLoose.add(looseKey(strict));
      keyboard.add(keyboardKey(strict));
    }
    keysById.set(entry.id, { loose, keyboard });
    for (const key of loose) (looseOwners.get(key) ?? looseOwners.set(key, new Set()).get(key)).add(entry.id);
    for (const key of plainLoose) (plainLooseOwners.get(key) ?? plainLooseOwners.set(key, new Set()).get(key)).add(entry.id);
    for (const key of keyboard) (keyboardOwners.get(key) ?? keyboardOwners.set(key, new Set()).get(key)).add(entry.id);
  }
  for (const [key, owners] of looseOwners) {
    if (owners.size > 1 && plainLooseOwners.has(key)) {
      problems.push(`loose alias key ${JSON.stringify(key)} is shared by ${[...owners].sort().join(", ")}`);
    }
  }
  const droppedKeyboardKeys = [];
  for (const [key, owners] of keyboardOwners) {
    if (owners.size > 1) {
      droppedKeyboardKeys.push(key);
      warnings.push(`keyboard alias key ${JSON.stringify(key)} is shared by ${[...owners].sort().join(", ")}; dropped from both`);
    }
  }
  for (const { entry } of normalized) {
    const keys = keysById.get(entry.id);
    entry.aliasKeys = sortedUnique([...keys.loose]);
    entry.keyboardAliasKeys = sortedUnique([...keys.keyboard].filter((key) => keyboardOwners.get(key).size === 1));
    if (!entry.aliasKeys.length) problems.push(`${entry.id}: no alias keys`);
    if (!entry.keyboardAliasKeys.length) warnings.push(`${entry.id}: every keyboard alias key was dropped`);
  }

  // Case-sensitive aliases are matched on acronymFormKey (surface keys of their acronym words), never on their
  // loose key, which merges ЦБ with СБ and SB (registry/aliases.ts). Collisions are checked on that key. Their
  // loose keys leave the plain index, so no plain name of the same entry may share one.
  const acronymOwners = new Map();
  for (const { entry, allNames } of normalized) {
    const looseKeys = keysById.get(entry.id).loose;
    const caseSensitive = new Set(entry.matchPolicy.caseSensitiveAliases);
    const plainLoose = new Set(allNames.filter((name) => !caseSensitive.has(name)).map((name) => looseKey(strictKey(name))));
    for (const alias of caseSensitive) {
      if (!keyedWords(alias).some((word) => isAcronymWord(word.text))) {
        problems.push(`${entry.id}: case-sensitive alias ${JSON.stringify(alias)} has no upper-case acronym word`);
        continue;
      }
      const key = looseKey(strictKey(alias));
      if (!looseKeys.has(key)) {
        problems.push(`${entry.id}: case-sensitive alias ${JSON.stringify(alias)} must also be a name or alias`);
        continue;
      }
      if (plainLoose.has(key)) {
        problems.push(`${entry.id}: case-sensitive alias ${JSON.stringify(alias)} shares its loose key with a name that is not case-sensitive`);
      }
      const formKey = acronymFormKey(alias);
      (acronymOwners.get(formKey) ?? acronymOwners.set(formKey, new Set()).get(formKey)).add(entry.id);
    }
  }
  for (const [key, owners] of acronymOwners) {
    if (owners.size > 1) problems.push(`acronym alias ${JSON.stringify(key)} is shared by ${[...owners].sort().join(", ")}`);
  }

  if (problems.length) throw new RegistryBuildError(problems);

  const entries = normalized.map(({ entry }) => entry).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // The structured scopes must give the expected resolver answers and the scope cases above. A case whose
  // expected entry is absent (a partial or synthetic registry) is skipped; hostile URLs must never match.
  const resolver = createResolver(entries);
  for (const [url, expected] of [...RESOLVER_CASES, ...SCOPE_CASES]) {
    if (expected !== null && !ids.has(expected)) continue;
    const got = resolver.resolveUrl(url)?.registryId ?? null;
    if (got !== expected) problems.push(`resolve ${url}: got ${got}, expected ${expected}`);
  }
  if (problems.length) throw new RegistryBuildError(problems);

  const version = createHash("sha256").update(JSON.stringify(entries)).digest("hex");
  const stats = {
    entries: entries.length,
    byFolder: Object.fromEntries(
      Object.keys(REGISTRY_FOLDERS).map((folder) => [folder, sources.filter((source) => source.folder === folder).length]),
    ),
    channelKeys: channelOwners.size,
    namesAndAliases,
    looseKeys: looseOwners.size,
    keyboardKeys: keyboardOwners.size,
    droppedKeyboardKeys: droppedKeyboardKeys.sort(),
    acronymForms: acronymOwners.size,
  };
  return { entries, version, warnings, stats };
}

/** Keep unquoted ISO dates as strings. YAML timestamps would silently normalize a date such as 2026-02-30. */
export function readRegistrySources(directory = REGISTRY_DIR) {
  const sources = [];
  for (const folder of Object.keys(REGISTRY_FOLDERS)) {
    const files = readdirSync(path.join(directory, folder))
      .filter((file) => file.endsWith(".yaml"))
      .sort();
    for (const file of files) {
      const raw = load(readFileSync(path.join(directory, folder, file), "utf8"), { schema: JSON_SCHEMA });
      sources.push({ raw, folder, file });
    }
  }
  return sources;
}

export function buildRegistryFromDisk(directory = REGISTRY_DIR) {
  return buildRegistry(readRegistrySources(directory));
}

export function renderRegistryModule(result) {
  return [
    "// Generated by scripts/build-registry.mjs from data/registry/**/*.yaml. Do not edit by hand.",
    "// Rebuild with `npm run build:registry`; `node --experimental-strip-types scripts/build-registry.mjs --check`",
    "// fails when this file is stale. Evaluate review status and expiry at the point of use.",
    'import type { RegistryEntry } from "./types.ts";',
    "",
    `export const REGISTRY_VERSION = "${result.version}";`,
    "",
    `export const REGISTRY_ENTRIES: readonly RegistryEntry[] = ${JSON.stringify(result.entries, null, 2)};`,
    "",
  ].join("\n");
}

function main() {
  const check = process.argv.includes("--check");
  let result;
  try {
    result = buildRegistryFromDisk();
  } catch (error) {
    if (error instanceof RegistryBuildError) {
      console.error(error.message);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  for (const warning of result.warnings) console.warn(`warning: ${warning}`);
  const output = renderRegistryModule(result);
  const { stats } = result;
  const summary =
    `${stats.entries} entries (${Object.entries(stats.byFolder).map(([folder, count]) => `${folder} ${count}`).join(", ")}), ` +
    `${stats.channelKeys} channel keys, ${stats.namesAndAliases} names and aliases, ` +
    `${stats.looseKeys} loose keys, ${stats.keyboardKeys} keyboard keys, version ${result.version.slice(0, 12)}`;
  if (check) {
    let current = "";
    try {
      current = readFileSync(OUTPUT_FILE, "utf8").replaceAll("\r\n", "\n");
    } catch {
      current = "";
    }
    if (current !== output) {
      console.error("src/modules/sources/domain/registry/registry.generated.ts is stale: run npm run build:registry");
      process.exitCode = 1;
      return;
    }
    console.log(`registry.generated.ts is up to date: ${summary}`);
    return;
  }
  writeFileSync(OUTPUT_FILE, output);
  console.log(`Wrote src/modules/sources/domain/registry/registry.generated.ts: ${summary}`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
