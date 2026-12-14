// Only code can mark non-factual content. Match a complete template, never a prefix such as "Batafsil".
// Numeric content is left uncovered except inside a recognised URL, list marker or keycap.
import { segmentText, segmentTokens, type SentenceSpan } from "./segment.ts";

const LIST_MARKER = /^(?:[1-9]\d?[.)]|\d\uFE0F?\u20E3|[•‣◦▸–—-])$/u;
const HANDLE = /^@[a-z_]{4,32}$/iu;
const KNOWN_TAGS = new Set([
  "#tezkor", "#yangiliklar", "#ta'lim", "#iqtisodiyot", "#valyuta", "#metro", "#toshkent",
  "#тезкор", "#янгиликлар", "#таълим", "#иқтисодиёт", "#валюта", "#метро", "#тошкент",
  "#новости", "#погода", "#ташкент", "#образование", "#breaking", "#news", "#education",
]);
const LABEL = /^(?:diqqat|tezkor|shoshilinch|muhim|диққат|тезкор|шошилинч|муҳим|срочно|внимание|breaking|attention)!*$/u;
const LINK_LABEL = /^(?:batafsil|havola|manba|батафсил|ҳавола|манба|подробнее(?: по ссылке)?|источник|read more|source):?\s+(\S+)$/iu;
const SUBSCRIBE = new Set([
  "obuna bo'ling", "kanalga obuna bo'ling", "kanalimizga obuna bo'ling", "kanalimizga a'zo bo'ling",
  "ulashing", "do'stlaringizga ulashing", "обуна бўлинг", "каналга обуна бўлинг",
  "каналимизга обуна бўлинг", "улашинг", "дўстларингизга улашинг",
  "подписывайтесь", "подписывайтесь на наш канал", "поделитесь", "поделитесь с друзьями",
  "subscribe", "subscribe to our channel", "follow us", "share", "share with friends",
]);

function normalized(value: string) {
  return value.toLowerCase().replace(/[ʻʼ‘’\u0060´]/gu, "'").replace(/[ \t]+/gu, " ").trim();
}

// Accepted solely as boilerplate. No link here is ever fetched or treated as an official source.
function knownHost(host: string) {
  if (host.length > 253) return false;
  const labels = host.split(".");
  const tld = labels.pop() ?? "";
  return labels.length > 0 && /^(?:uz|example|com|org|net|gov|edu|ru|me)$/iu.test(tld)
    && labels.every((part) => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/iu.test(part));
}

function isLink(value: string) {
  if (value.length > 2048 || /[\s\\<>"\p{Cc}]/u.test(value)) return false;
  const link = value.replace(/[.,!?;:]$/u, "");
  const host = link.replace(/^https?:\/\//iu, "").split(/[/?#]/u, 1)[0];
  return /^(?:https?:\/\/|www\.)/iu.test(link) || link.includes("/")
    ? knownHost(host)
    : false;
}

function isMail(value: string) {
  const parts = value.replace(/[.,!?;:]$/u, "").split("@");
  return parts.length === 2 && /^[a-z._+-]{1,64}$/iu.test(parts[0]) && !/\p{N}/u.test(parts[1]) && knownHost(parts[1]);
}

function isHeader(text: string) {
  const line = text.startsWith("[") && text.endsWith("]") ? text.slice(1, -1) : text;
  const source = line.match(/^(?:Forwarded from|Переслано из|Переслано от|Yuborilgan xabar):? (.+)$/u)?.[1];
  // Require a bounded channel name or handle. Pasted headers never authenticate an author.
  return !!source && (HANDLE.test(source) || /^(?:\p{Lu}[\p{L}_-]{1,24})(?: \p{Lu}[\p{L}_-]{1,24}){0,2}$/u.test(source));
}

function isCallToAction(value: string) {
  if (/^@[a-z_]{4,32} (?:ga obuna bo'ling|— tezkor xabarlar)$/u.test(value)) return true;
  if (/^batafsil @[a-z_]{4,32} da$/u.test(value)) return true;
  const words = value.replace(/:? @[a-z_]{4,32}$/u, "").replace(/[!:]$/u, "");
  return SUBSCRIBE.has(words);
}

/** True for a standalone footer, label or structural fragment. A mention inside a claim remains content. */
export function isFiller(text: string): boolean {
  const raw = text.trim();
  if (!/[\p{L}\p{N}]/u.test(raw) || LIST_MARKER.test(raw)) return true;
  if (raw.length > 2200 || /[\n\r\u2028\u2029]/u.test(raw)) return false;
  if (isLink(raw) || isMail(raw) || isHeader(raw)) return true;
  // Remove only decorative markers from the template. Numeric keycaps that carry a value are retained.
  const plain = segmentTokens(raw)
    .filter((t) => !t.emoji || /\p{N}/u.test(t.value))
    .map((t) => t.value).join(" ");
  if (isLink(plain) || isMail(plain)) return true;
  const link = plain.match(LINK_LABEL)?.[1];
  if (link && isLink(link)) return true;
  if (plain.length > 150 || /\p{N}/u.test(plain)) return false;
  const value = normalized(plain);
  if (value === "" || HANDLE.test(value) || LABEL.test(value)) return true;
  if (value.split(" ").every((tag) => KNOWN_TAGS.has(tag))) return true;
  const items = value.split(" | ");
  if (items.every(isCallToAction)) return true;
  return items.length > 1 && knownHost(items[0]) && items.slice(1).every((item) => /^(?:telegram|instagram|youtube|facebook)$/u.test(item));
}

/** Sorted UTF-16 spans for the coverage calculation. Only indisputable tokens are ignored within a claim. */
export function fillerSpans(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  for (const { start, end } of segmentText(text).segments) {
    const fragment = text.slice(start, end);
    if (isFiller(fragment)) {
      spans.push({ start, end });
      continue;
    }
    const tokens = segmentTokens(fragment);
    for (const token of tokens) {
      const leading = token.start === 0;
      const value = token.value;
      const marker = LIST_MARKER.test(value) && (!/^[—–-]$/u.test(value) || /^\p{Ll}/u.test(tokens[1]?.value ?? ""));
      if ((leading && marker) ||
          (leading && KNOWN_TAGS.has(normalized(value)) && !/^(?:da|dan|ga|ning|ni)$/iu.test(tokens[1]?.value ?? "")) ||
          (token.emoji && !/\p{N}/u.test(value)) || isLink(value) || isMail(value)) {
        const punctuation = !token.emoji && /[.,!?;:]$/u.test(value) && !LIST_MARKER.test(value);
        spans.push({ start: start + token.start, end: start + token.end - Number(punctuation) });
      }
    }
  }
  return spans;
}
