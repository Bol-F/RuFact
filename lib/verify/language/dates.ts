// Dates as Uzbek (Latin and Cyrillic), Russian and English texts write them, read only far enough to
// tell "the source is more exact than the claim" from "the source says something else".

/** A calendar date that a text names with its year: perhaps also a month, perhaps also a day. */
export interface DateMention {
  year: number;
  month?: number;
  day?: number;
  start: number;
  end: number;
}

// \b is ASCII-only in JavaScript, so word edges are spelled out for Cyrillic and oʻ gʻ.
const B = "(?<![\\p{L}\\p{N}])";
const E = "(?![\\p{L}\\p{N}])";
const YEAR = "(1\\d{3}|20\\d{2})";
const DAY = "(0?[1-9]|[12]\\d|3[01])";
const UZ_SUFFIX = "(?:i|si)?(?:ning|ni|gacha|ga|dagi|dan|da|gi)?";
const UZ_CYRILLIC_SUFFIX = "(?:и|си)?(?:нинг|ни|гача|га|даги|дан|да|ги)?";
const MONTH = "(" + [
  "january|february|march|april|june|july|august|september|october|november|december",
  "(?:jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?",
  `(?:yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|senty?abr|okty?abr|noyabr|dekabr)${UZ_SUFFIX}`,
  `(?:январ|феврал|апрел|июн|июл|сентябр|сентабр|октябр|октабр|ноябр|декабр)(?:я|е|ю|ём|ем|ь?${UZ_CYRILLIC_SUFFIX})`,
  `(?:март|август)(?:а|е|у|ом|${UZ_CYRILLIC_SUFFIX})`,
  `ма(?:я|е|ю|ем|й${UZ_CYRILLIC_SUFFIX})`,
].join("|") + ")";
// "2023-yil", "2023 yilning", "2023 йилда", "2023 года", "2023 г."
const YEAR_WORD = "(?:(?:-|\\s)?(?:yil(?:i|da|ning|gi|dagi|dan|ga|gacha)?|йил(?:и|да|нинг|ги|даги|дан|га|гача)?)" + E +
  "|\\s?(?:года|году|год|г\\.|г)" + E + ")?";
const MONTH_WORD = "(?:\\s+(?:oy(?:i|ida|ining|idagi)?|ой(?:и|ида|ининг|идаги)?)" + E + ")?";
const DAY_WORD = "(?:\\s+(?:kuni|куни)" + E + ")?";
const ORDINAL = "(?:st|nd|rd|th)?";

const MONTH_PREFIXES: [string, number][] = [
  ["jan", 1], ["yanvar", 1], ["feb", 2], ["fevral", 2], ["mar", 3], ["apr", 4], ["may", 5], ["jun", 6], ["iyun", 6],
  ["jul", 7], ["iyul", 7], ["aug", 8], ["avgust", 8], ["sep", 9], ["sent", 9], ["oct", 10], ["okt", 10], ["nov", 11],
  ["noyabr", 11], ["dec", 12], ["dek", 12],
  ["январ", 1], ["феврал", 2], ["март", 3], ["апрел", 4], ["июн", 6], ["июл", 7], ["август", 8], ["сент", 9],
  ["окт", 10], ["ноябр", 11], ["декабр", 12], ["ма", 5],
];
const monthOf = (word: string) => MONTH_PREFIXES.find(([prefix]) => word.toLowerCase().startsWith(prefix))![1];

type Shape = [RegExp, (match: RegExpMatchArray) => { year: string; month?: number; day?: string }];
const SHAPES: Shape[] = [
  // 2023-yil 30-aprelda · 2023 йил 30 апрель куни
  [new RegExp(`${B}${YEAR}${YEAR_WORD}\\s+${DAY}(?:-|\\s)?${MONTH}${E}${DAY_WORD}`, "giu"),
    m => ({ year: m[1], day: m[2], month: monthOf(m[3]) })],
  // 30 апреля 2023 года · 30-aprel 2023-yil · 30th of April, 2023
  [new RegExp(`${B}${DAY}${ORDINAL}(?:-|\\s+of\\s+|\\s)?${MONTH}${E}${DAY_WORD},?\\s*${YEAR}(?!\\d)${YEAR_WORD}`, "giu"),
    m => ({ day: m[1], month: monthOf(m[2]), year: m[3] })],
  // April 30, 2023
  [new RegExp(`${B}${MONTH}\\s+${DAY}${ORDINAL},?\\s+${YEAR}${E}`, "giu"),
    m => ({ month: monthOf(m[1]), day: m[2], year: m[3] })],
  // 30.04.2023
  [new RegExp(`(?<![\\d.])(\\d{1,2})\\.(\\d{1,2})\\.${YEAR}(?!\\d|\\.\\d)`, "gu"),
    m => ({ day: m[1], month: Number(m[2]), year: m[3] })],
  // 2023-04-30
  [new RegExp(`(?<![\\d-])${YEAR}-(\\d{2})-(\\d{2})(?![\\d-])`, "gu"),
    m => ({ year: m[1], month: Number(m[2]), day: m[3] })],
  // 2023-yil aprel oyida · 2023 йил апрель ойида
  [new RegExp(`${B}${YEAR}${YEAR_WORD}\\s+${MONTH}${E}${MONTH_WORD}`, "giu"),
    m => ({ year: m[1], month: monthOf(m[2]) })],
  // апреле 2023 года · April 2023 · aprel oyida 2023-yil
  [new RegExp(`${B}${MONTH}${E}${MONTH_WORD}(?:,|\\s+of)?\\s+${YEAR}(?!\\d)${YEAR_WORD}`, "giu"),
    m => ({ month: monthOf(m[1]), year: m[2] })],
  // 2023 · 2023-yilda · 2023 году
  [new RegExp(`(?<![\\p{L}\\p{N}.,])${YEAR}(?!\\d|[.,]\\d)${YEAR_WORD}`, "giu"), m => ({ year: m[1] })],
];

function realDay(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return month >= 1 && month <= 12 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Every date in the text that names its year, most exact reading first, in reading order. */
export function dateMentions(text: string): DateMention[] {
  const mentions: DateMention[] = [];
  const taken = new Uint8Array(text.length + 1);
  for (const [pattern, read] of SHAPES) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (taken.subarray(start, end).some(Boolean)) continue;
      const { year, month, day } = read(match);
      // An impossible date ("31.02.2023") is left in the text as words, never read as another date.
      if (day !== undefined && !realDay(Number(year), month!, Number(day))) continue;
      if (month !== undefined && (month < 1 || month > 12)) continue;
      taken.fill(1, start, end);
      mentions.push({ year: Number(year), ...(month ? { month } : {}), ...(day ? { day: Number(day) } : {}), start, end });
    }
  }
  return mentions.sort((a, b) => a.start - b.start);
}

// Words that only attach a date to its sentence.
const DATE_GLUE = new Set(["в", "во", "on", "in", "of", "the"]);

/** The months a text names in words, with or without a year. */
export function monthsIn(text: string): number[] {
  return [...text.matchAll(new RegExp(`${B}${MONTH}${E}`, "giu"))].map(match => monthOf(match[1]));
}

function wordsOutsideDates(text: string, mentions: readonly DateMention[]) {
  let rest = "";
  let from = 0;
  for (const mention of mentions) {
    rest += `${text.slice(from, mention.start)} `;
    from = mention.end;
  }
  rest += text.slice(from);
  // In their order: "A defeated B" and "B defeated A" are the same words and different claims.
  return wordsOf(rest).filter(word => !DATE_GLUE.has(word));
}

export function wordsOf(text: string) {
  const words = text.toLowerCase().replace(/[’‘ʻʼ`´]/gu, "'").match(/[\p{L}\p{N}']+/gu) ?? [];
  return words.map(word => word.replace(/^'+|'+$/gu, "")).filter(Boolean);
}

// "Since 2023" and "before 2023" set a limit, they do not say when. "Before 30 April 2023" does not make
// "before 2023" true, so a date used as a limit is never treated as only more exact.
const LIMIT_BEFORE = new Set([
  "before", "after", "since", "until", "till", "by", "from", "to", "through", "around", "about", "circa",
  "до", "после", "с", "со", "к", "от", "по", "около", "начиная", "примерно", "taxminan", "тахминан",
]);
const LIMIT_AFTER = new Set([
  "keyin", "beri", "oldin", "qadar", "boshlab", "so'ng", "song", "avval", "buyon", "ilgari", "gacha",
  "кейин", "бери", "олдин", "қадар", "бошлаб", "сўнг", "аввал", "буён", "илгари", "гача", "ago", "onwards", "onward", "назад",
]);
function isLimit(text: string, mention: DateMention) {
  const before = wordsOf(text.slice(0, mention.start)).at(-1);
  const after = wordsOf(text.slice(mention.end))[0];
  return (before !== undefined && LIMIT_BEFORE.has(before)) || (after !== undefined && LIMIT_AFTER.has(after)) ||
    /(?:dan|gacha|дан|гача)$/iu.test(text.slice(mention.start, mention.end).trim());
}

/**
 * The model called a claim false and offered a replacement. If the replacement is the claim with nothing
 * changed but a more exact date ("in April 2023" became "on 30 April 2023"), and a quoted passage states
 * that date, the claim was not contradicted. Returns the exact date as the replacement words it.
 */
export function agreeingDate(claim: string, replacement: string, passages: readonly string[]): string | null {
  const inClaim = dateMentions(claim);
  const inReplacement = dateMentions(replacement);
  if (inClaim.length !== 1 || inReplacement.length !== 1) return null;
  const [coarse] = inClaim;
  const [exact] = inReplacement;
  if (isLimit(claim, coarse) || isLimit(replacement, exact)) return null;
  const moreExact = (coarse.month === undefined && exact.month !== undefined) || (coarse.day === undefined && exact.day !== undefined);
  if (!moreExact || exact.year !== coarse.year ||
    (coarse.month !== undefined && exact.month !== coarse.month) ||
    (coarse.day !== undefined && exact.day !== coarse.day)) return null;
  // Any other changed or moved word, a dropped "not" included, is a real difference.
  const claimWords = wordsOutsideDates(claim, inClaim);
  const replacementWords = wordsOutsideDates(replacement, inReplacement);
  if (claimWords.length === 0 || claimWords.join(" ") !== replacementWords.join(" ")) return null;
  const stated = passages.some(passage => dateMentions(passage).some(date =>
    date.year === exact.year && date.month === exact.month && (exact.day === undefined || date.day === exact.day)));
  return stated ? replacement.slice(exact.start, exact.end).trim() : null;
}

/**
 * The passages give the claim's date with one part of it changed: another day of the same month, or the same day of
 * another month. Null when a passage gives the claim's own date too, or gives no date that near. A date used as a
 * limit ("until 1 May") is left to the model.
 */
export function neighbouringDate(claim: string, passages: readonly string[]): { claim: string; source: string } | null {
  const said = dateMentions(claim);
  if (said.length !== 1 || said[0].day === undefined || isLimit(claim, said[0])) return null;
  const [date] = said;
  let other: string | null = null;
  for (const passage of passages) {
    for (const found of dateMentions(passage)) {
      if (found.year !== date.year || found.month === undefined) continue;
      const sameMonth = found.month === date.month, sameDay = found.day === date.day;
      if (sameMonth && (sameDay || found.day === undefined)) return null;
      if (found.day !== undefined && (sameMonth || sameDay) && !isLimit(passage, found)) other ??= passage.slice(found.start, found.end).trim();
    }
  }
  return other ? { claim: claim.slice(date.start, date.end).trim(), source: other } : null;
}

const RELATIVE_DAY = /(?<![\p{L}\p{N}])(?:bugun(?:gi)?|kecha(?:gi)?|ertaga|hozir(?:gi)?|shu kun\p{L}*|бугун(?:ги)?|кеча(?:ги)?|эртага|ҳозир(?:ги)?|сегодня(?:шн\p{L}+)?|вчера(?:шн\p{L}+)?|завтра(?:шн\p{L}+)?|сейчас|today|yesterday|tomorrow|tonight|now)(?![\p{L}\p{N}])/iu;

/** Does the text count from its own day: "today", "yesterday"? Read in all three languages, because posts mix them. */
export const countsFromToday = (text: string) => RELATIVE_DAY.test(text);
