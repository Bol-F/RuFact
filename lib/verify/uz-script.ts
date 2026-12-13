// Uzbek script folding and key tiers for the v5 verification pipeline.
//
// Ported from the R3 research prototype (v5-design/r3-prototype/uz-nlp.ts, 2026-12-13): apostrophe,
// confusable and mixed-script folding, Uzbek Cyrillic -> Latin 1995 -> Latin 2026, the three key tiers
// (strict, loose, keyboard) and suffix-aware alias stems. Dates, numbers and negation are ported by the
// extractor slice (lib/verify/extract/*); they build on the tier helpers defined here.
//
// Pure module: no I/O, no environment, no clock, no Intl.Segmenter.

import { segmentSentences } from "./segment.ts";

export type Lang = "uz" | "ru" | "en";
export type Orthography = "1995" | "2026" | "mixed" | "unknown";
export type KeyTier = "strict" | "loose" | "keyboard";

export const KEY_TIERS: readonly KeyTier[] = Object.freeze(["strict", "loose", "keyboard"]);

/** ʻ in oʻ and gʻ (1995 spelling). */
export const TURNED_COMMA = "ʻ";
/** ʼ, the tutuq belgisi. */
export const TUTUQ = "ʼ";

// Every character people type for ʻ and ʼ. U+00B4 must be replaced before NFKC (NFKC turns it into
// U+0020 U+0301), and U+0060 splits words in Intl.Segmenter, so both are folded first.
export const APOSTROPHES = "'`´ʹʻʼʽ‘’′＇";
const A = `[${APOSTROPHES}]`;

// ʻ: o/g + mark + letter, or a word-final gʻ (togʻ, bogʻ), but not after -ng (keling', ming' end a quote).
const TURNED_RE = new RegExp(String.raw`(?<=[oOgG])${A}(?=\p{L})|(?<=(?<![nN])[gG])${A}(?!\p{L})`, "gu");
// ʼ: between two letters when the first one is not o/g (sanʼat, maʼlumot, sheʼr).
const TUTUQ_RE = new RegExp(String.raw`(?<=\p{L})(?<![oOgG])${A}(?=\p{L})`, "gu");
// A word: letters and marks, inner apostrophes, and a final mark only where it can be a final gʻ.
const TOKEN_SOURCE = String.raw`\p{L}(?:[\p{L}\p{M}]|${A}(?=\p{L})|(?<=(?<![nN])[gG])${A}|(?<=[oO])\u{02BB})*`;
const TOKEN_RE = new RegExp(TOKEN_SOURCE, "gu");

const UZBEK_CYRILLIC_LETTERS = /[ўқғҳЎҚҒҲ]/u;
const CYRILLIC = /\p{Script=Cyrillic}/u;
const LETTER = /\p{L}/u;

export function normalizeApostrophes(text: string): string {
  return text
    .replace(/[óÓ]/gu, (c) => (c === "ó" ? "o" : "O") + TURNED_COMMA)
    .replace(/[ǵǴ]/gu, (c) => (c === "ǵ" ? "g" : "G") + TURNED_COMMA)
    .replace(TURNED_RE, TURNED_COMMA)
    .replace(TUTUQ_RE, TUTUQ);
}

/** s-comma -> s-cedilla (the 2026 letter is U+015F), Turkish-keyboard İ/ı, stray U+0307 after i. */
export function foldConfusables(text: string): string {
  return text
    .replace(/ș/gu, "ş")
    .replace(/Ș/gu, "Ş")
    .replace(/İ/gu, "I")
    .replace(/ı/gu, "i")
    .replace(/i̇/gu, "i");
}

const CYR_TO_LAT_GLYPH: Readonly<Record<string, string>> = {
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x",
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X", У: "Y",
};
const LAT_TO_CYR_GLYPH: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(CYR_TO_LAT_GLYPH).map(([cyrillic, latin]) => [latin, cyrillic]),
);

/** In a word that mixes scripts, replace look-alike letters of the minority script. */
export function foldMixedScript(token: string): string {
  const latin = token.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const cyrillic = token.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  if (!latin || !cyrillic || latin === cyrillic) return token;
  const toLatin = latin > cyrillic;
  const map = toLatin ? CYR_TO_LAT_GLYPH : LAT_TO_CYR_GLYPH;
  const minority = toLatin ? /\p{Script=Cyrillic}/u : /\p{Script=Latin}/u;
  const chars = [...token];
  if (!chars.filter((c) => minority.test(c)).every((c) => c in map)) return token; // genuinely mixed
  return chars.map((c) => (minority.test(c) ? map[c] : c)).join("");
}

const CYR_LAT: Readonly<Record<string, string>> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k",
  л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x",
  ч: "ch", ш: "sh", щ: "shch", ы: "i", э: "e", ю: "yu", я: "ya",
  ў: `o${TURNED_COMMA}`, қ: "q", ғ: `g${TURNED_COMMA}`, ҳ: "h",
};
const CYR_VOWELS = new Set([..."аоэеиуўёюяы"]);
const LAT_VOWELS = new Set([..."aeiou"]);
const isUpper = (c: string | undefined) => c !== undefined && c !== c.toLowerCase();
const isLetter = (c: string | undefined) => c !== undefined && LETTER.test(c);

// Word-start exceptions (Cyrillic stem -> Latin 1995); suffixes may follow the stem. The reviewed list
// (lotin-kirill, about 1,080 pairs) is a later addition; these four are the R3 prototype set.
const CYR_EXCEPTIONS: readonly (readonly [string, string])[] = [
  ["сентябрь", "sentabr"],
  ["сентябр", "sentabr"],
  ["октябрь", "oktabr"],
  ["октябр", "oktabr"],
];

function caseLike(out: string, source: string, prev: string | undefined, next: string | undefined): string {
  if (!isUpper(source)) return out;
  if (out.length <= 1) return out.toUpperCase();
  // A digraph from a capital: all caps inside a capitalised run (ШАҲАР -> SHAHAR, АҚШ -> AQSH),
  // title case otherwise (Шаҳар -> Shahar, Ш. -> Sh.).
  const allCaps = isLetter(next) ? isUpper(next) : isUpper(prev);
  return allCaps ? out.toUpperCase() : out[0].toUpperCase() + out.slice(1);
}

function cyrRunToLatin(run: string): string {
  const lower = run.toLowerCase();
  let start = 0;
  let out = "";
  for (const [stem, latin] of CYR_EXCEPTIONS) {
    if (lower.startsWith(stem) && stem.length > start) {
      start = stem.length;
      out = isUpper(run[0]) ? latin[0].toUpperCase() + latin.slice(1) : latin;
    }
  }
  const chars = [...run];
  for (let i = start; i < chars.length; i += 1) {
    const c = chars[i];
    const l = c.toLowerCase();
    const prev = chars[i - 1]?.toLowerCase();
    const next = chars[i + 1]?.toLowerCase();
    let o: string;
    if (l === "е") {
      const ye =
        i === 0 ||
        (prev !== undefined && (CYR_VOWELS.has(prev) || LAT_VOWELS.has(prev) || prev === "ъ" || prev === "ь"));
      o = ye ? "ye" : "e";
    } else if (l === "ц") {
      o = prev !== undefined && (CYR_VOWELS.has(prev) || LAT_VOWELS.has(prev)) ? "ts" : "s";
    } else if (l === "ъ") {
      o = prev === "ў" || prev === "ғ" || (next !== undefined && "еёюя".includes(next)) ? "" : TUTUQ;
    } else if (l === "ь") {
      o = "";
    } else if (l === "о" && prev === "ь") {
      o = "yo";
    } else if (l === "ҳ" && prev === "с") {
      o = `${TUTUQ}h`; // сҳ is s + h, not sh (Исҳоқ -> Isʼhoq)
    } else {
      o = CYR_LAT[l] ?? c;
    }
    out += caseLike(o, c, chars[i - 1], chars[i + 1]);
  }
  return out;
}

/** Uzbek Cyrillic -> Latin (1995). Non-Cyrillic text is left as it is. */
export function cyrillicToLatin1995(text: string): string {
  return text.replace(/\p{Script=Cyrillic}+/gu, cyrRunToLatin);
}

const L95_TO_26 = new RegExp(`([sS])${TUTUQ}([hH])|([sS][hH])|([cC][hH])|([oOgG])${TURNED_COMMA}`, "gu");
const TURNED_LETTER: Readonly<Record<string, string>> = { o: "ö", O: "Ö", g: "ğ", G: "Ğ" };

/** Latin 1995 -> Latin 2026 (law OʻRQ-1184): sh ch oʻ gʻ -> ş ç ö ğ; sʼh -> sh (now plain s + h). */
export function latin1995ToLatin2026(text: string): string {
  return normalizeApostrophes(text).replace(
    L95_TO_26,
    (_match: string, s?: string, h?: string, sh?: string, ch?: string, og?: string) => {
      if (s) return s + h;
      if (sh) return isUpper(sh[0]) ? "Ş" : "ş";
      if (ch) return isUpper(ch[0]) ? "Ç" : "ç";
      return TURNED_LETTER[og ?? ""] ?? "";
    },
  );
}

/** Latin 2026 -> Latin 1995: ş ç ö ğ -> sh ch oʻ gʻ; s + h -> sʼh. */
export function latin2026ToLatin1995(text: string): string {
  const chars = [...foldConfusables(text)];
  return chars
    .map((c, i) => {
      const prev = chars[i - 1];
      const next = chars[i + 1];
      switch (c) {
        case "ş":
          return "sh";
        case "ç":
          return "ch";
        case "ö":
          return `o${TURNED_COMMA}`;
        case "ğ":
          return `g${TURNED_COMMA}`;
        case "Ş":
          return caseLike("sh", c, prev, next);
        case "Ç":
          return caseLike("ch", c, prev, next);
        case "Ö":
          return `O${TURNED_COMMA}`;
        case "Ğ":
          return `G${TURNED_COMMA}`;
        default:
          return (c === "s" || c === "S") && (next === "h" || next === "H") ? c + TUTUQ : c;
      }
    })
    .join("");
}

const HAS_1995_TURNED = new RegExp(`[oOgG]${TURNED_COMMA}`, "u");
const SPLIT_SH = new RegExp(`([sS])${TUTUQ}([hH])`, "gu");

/** Which Latin orthography a text uses. In 2026 text, "sh" is s + h, so it must not become ş. */
export function latinOrthography(text: string): Orthography {
  const t = normalizeApostrophes(foldConfusables(text));
  const has2026 = /[şçöğŞÇÖĞ]/u.test(t);
  const has1995 = HAS_1995_TURNED.test(t);
  return has2026 && has1995 ? "mixed" : has2026 ? "2026" : has1995 ? "1995" : "unknown";
}

/** True when the word (after mixed-script folding) is written in Cyrillic. */
export function isCyrillicWord(token: string): boolean {
  return CYRILLIC.test(foldMixedScript(token));
}

/** True when the text contains one of the Uzbek-only Cyrillic letters ў қ ғ ҳ. */
export function hasUzbekCyrillicLetters(text: string): boolean {
  return UZBEK_CYRILLIC_LETTERS.test(text);
}

function tokenKey(token: string, ortho: Orthography): string {
  let t = normalizeApostrophes(foldConfusables(foldMixedScript(token)));
  if (CYRILLIC.test(t)) t = latin1995ToLatin2026(cyrillicToLatin1995(t));
  else if (ortho === "2026" || /[şçöğŞÇÖĞ]/u.test(t)) t = t.replace(SPLIT_SH, "$1$2");
  else t = latin1995ToLatin2026(t);
  return t.toLowerCase();
}

/** Per-call memo: texts repeat words, and hostile input repeats one word thousands of times. */
function memoized<T>(compute: (token: string) => T): (token: string) => T {
  const memo = new Map<string, T>();
  return (token) => {
    let value = memo.get(token);
    if (value === undefined) {
      value = compute(token);
      memo.set(token, value);
    }
    return value;
  };
}

/** Strict key: one form for Uzbek Cyrillic, Latin 1995 and Latin 2026 (and apostrophe variants). */
export function strictKey(text: string, lang: Lang = "uz", ortho?: Orthography): string {
  const t = text.replace(/´/gu, "'").normalize("NFKC");
  if (lang !== "uz") {
    const k = foldConfusables(t.replace(TOKEN_RE, memoized(foldMixedScript))).toLowerCase();
    return lang === "ru" ? k.replace(/ё/gu, "е") : k;
  }
  const o = ortho ?? latinOrthography(t);
  const key = memoized((token) => tokenKey(token, o));
  return t.replace(TOKEN_RE, key).normalize("NFC");
}

/** Loose key (recall only): Latin typed without marks; also merges the missing tutuq in Isʼhoq. */
export function looseKey(strict: string): string {
  return strict
    .replace(/ö/gu, "o")
    .replace(/ğ/gu, "g")
    .replace(/ş/gu, "sh")
    .replace(/ç/gu, "ch")
    .replace(/ʼ/gu, "");
}

/** Keyboard key (recall only): Uzbek Cyrillic typed on a Russian layout (ў қ ғ ҳ -> у к г х). */
export function keyboardKey(strict: string): string {
  return strict
    .replace(/ö/gu, "u")
    .replace(/ğ/gu, "g")
    .replace(/q/gu, "k")
    .replace(/h/gu, "x")
    .replace(/ş/gu, "sh")
    .replace(/ç/gu, "ch")
    .replace(/ʼ/gu, "");
}

// ------------------------------------------------------------------ key texts with span maps

/** One word of the input, with its keys on every tier. */
export interface KeyedWord {
  /** UTF-16 offsets of the word in the input text. */
  readonly start: number;
  readonly end: number;
  /** The word as written (with U+00B4 already folded to an apostrophe). */
  readonly text: string;
  readonly cyrillic: boolean;
  readonly strict: string;
  readonly loose: string;
  /** keyboardKey(strict) for Cyrillic words; the loose key for every other word (no keyboard tier). */
  readonly keyboard: string;
}

/** Key text of one tier: starts/ends map every UTF-16 unit of `text` back to its source in the input. */
export interface AnalysisText {
  readonly text: string;
  readonly starts: readonly number[];
  readonly ends: readonly number[];
}

/** Per unit of `text`: 0 outside a word, 1 inside a non-Cyrillic word, 2 inside a Cyrillic word. */
export type UnitSource = 0 | 1 | 2;

export interface TierText extends AnalysisText {
  readonly tier: KeyTier;
  readonly sources: readonly UnitSource[];
}

export interface TierTexts {
  readonly original: string;
  readonly lang: Lang;
  readonly words: readonly KeyedWord[];
  readonly strict: TierText;
  readonly loose: TierText;
  readonly keyboard: TierText;
}

/** All words of a text with their per-tier keys. */
export function keyedWords(original: string, lang: Lang = "uz"): KeyedWord[] {
  const src = original.replace(/´/gu, "'"); // same length, keeps offsets
  const ortho = lang === "uz" ? latinOrthography(src.normalize("NFKC")) : "unknown";
  const keysOf = memoized((written: string) => {
    const token = written.normalize("NFKC");
    const strict = lang === "uz" ? tokenKey(token, ortho) : strictKey(token, lang);
    const cyrillic = isCyrillicWord(token);
    const loose = looseKey(strict);
    return { cyrillic, strict, loose, keyboard: cyrillic && lang === "uz" ? keyboardKey(strict) : loose };
  });
  const words: KeyedWord[] = [];
  for (const m of src.matchAll(TOKEN_RE)) {
    const start = m.index ?? 0;
    words.push({ start, end: start + m[0].length, text: m[0], ...keysOf(m[0]) });
  }
  return words;
}

/** Builds the strict, loose and keyboard key texts of `original` in one pass. */
export function tierTexts(original: string, lang: Lang = "uz"): TierTexts {
  const src = original.replace(/´/gu, "'");
  const words = keyedWords(original, lang);
  const builders = KEY_TIERS.map((tier) => ({
    tier,
    text: "",
    starts: [] as number[],
    ends: [] as number[],
    sources: [] as UnitSource[],
  }));
  const push = (index: number, piece: string, start: number, end: number, source: UnitSource) => {
    const builder = builders[index];
    builder.text += piece;
    for (let k = 0; k < piece.length; k += 1) {
      builder.starts.push(start);
      builder.ends.push(end);
      builder.sources.push(source);
    }
  };
  const pushGap = (from: number, to: number) => {
    for (let i = from; i < to; i += 1) {
      const piece = src[i].normalize("NFKC");
      const source: UnitSource = LETTER.test(piece) ? 1 : 0;
      for (let t = 0; t < builders.length; t += 1) push(t, piece, i, i + 1, source);
    }
  };
  let last = 0;
  for (const word of words) {
    pushGap(last, word.start);
    const source: UnitSource = word.cyrillic ? 2 : 1;
    push(0, word.strict, word.start, word.end, source);
    push(1, word.loose, word.start, word.end, source);
    push(2, word.keyboard, word.start, word.end, source);
    last = word.end;
  }
  pushGap(last, src.length);
  const [strict, loose, keyboard] = builders.map((b) =>
    Object.freeze({ tier: b.tier, text: b.text, starts: b.starts, ends: b.ends, sources: b.sources }),
  );
  return Object.freeze({ original, lang, words, strict, loose, keyboard });
}

/** Strict key text with a span map (the R3 analysisText). */
export function analysisText(original: string, lang: Lang = "uz"): AnalysisText {
  const { text, starts, ends } = tierTexts(original, lang).strict;
  return { text, starts, ends };
}

// ------------------------------------------------------------------ tiered matching

/** Where a match is used decides which tiers may fire (ALGORITHM.md §6.1 item 2). */
export type TierContext =
  /** Negation, denial, relative-date and decision markers: keyboard tier for any Cyrillic word. */
  | "marker"
  /** Registry and place aliases, hooks, quote restoration: keyboard tier only in a sentence without ў қ ғ ҳ. */
  | "alias";

/** A pattern written once in strict (Latin 2026, lower-case) form, with derived loose and keyboard forms. */
export interface TierPattern {
  readonly strict: string;
  readonly loose: string;
  readonly keyboard: string;
  /** Checked against the original matched text on the keyboard tier (short markers: й[уў][кқ] for йўқ). */
  readonly keyboardGuard: RegExp | null;
}

export interface TierPatternOptions {
  /** Explicit loose-tier synonyms, e.g. { hafta: ["xafta"] }; the only hand-written variants allowed. */
  readonly looseSynonyms?: Readonly<Record<string, readonly string[]>>;
  readonly keyboardGuard?: RegExp;
}

const UZBEK_LETTER_IN_CLASS = /\[[^\]]*[öğşçʼÖĞŞÇ][^\]]*\]/u;

// Only syntax characters: identity escapes of anything else (\-) are errors with the u flag.
function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\/]/gu, "\\$&");
}

function applySynonyms(source: string, synonyms: Readonly<Record<string, readonly string[]>> | undefined) {
  if (!synonyms) return source;
  let out = source;
  for (const [word, alternatives] of Object.entries(synonyms)) {
    if (!out.includes(word)) throw new Error(`Loose synonym "${word}" does not occur in the pattern.`);
    out = out.split(word).join(`(?:${[word, ...alternatives].join("|")})`);
  }
  return out;
}

function compileCheck(source: string) {
  new RegExp(source, "u");
  return source;
}

/**
 * A tier pattern from a regular-expression source in strict form. The loose and keyboard forms are derived
 * with looseKey and keyboardKey, so Uzbek letters must not stand inside character classes ([şs] would become
 * [shs]); the constructor rejects that.
 */
export function tierPattern(strictSource: string, options: TierPatternOptions = {}): TierPattern {
  if (UZBEK_LETTER_IN_CLASS.test(strictSource)) {
    throw new Error("Tier patterns must not put ö ğ ş ç ʼ inside a character class.");
  }
  const strict = compileCheck(strictSource);
  const loose = compileCheck(applySynonyms(looseKey(strictSource), options.looseSynonyms));
  const keyboard = compileCheck(keyboardKey(strictSource));
  return Object.freeze({ strict, loose, keyboard, keyboardGuard: options.keyboardGuard ?? null });
}

function literalSource(key: string) {
  return key
    .trim()
    .split(/\s+/u)
    .map((part) => escapeRegExp(part))
    .join(String.raw`\s+`);
}

/** A tier pattern for a literal phrase (an alias, a hook, a quote): every form comes from the key functions. */
export function literalPattern(phrase: string, lang: Lang = "uz", options: { keyboardGuard?: RegExp } = {}): TierPattern {
  const strict = strictKey(phrase, lang);
  return Object.freeze({
    strict: literalSource(strict),
    loose: literalSource(looseKey(strict)),
    keyboard: literalSource(keyboardKey(strict)),
    keyboardGuard: options.keyboardGuard ?? null,
  });
}

export interface TierHit {
  readonly tier: KeyTier;
  /** UTF-16 offsets in the input text. */
  readonly start: number;
  readonly end: number;
  /** The original matched text. */
  readonly text: string;
  /** True when the hit only exists above the context's base tier (never decisive, §6.1). */
  readonly aboveBase: boolean;
}

export interface TierMatchOptions {
  readonly context: TierContext;
}

/** Base tiers: strict for markers; strict and loose for aliases, hooks and quote restoration. */
export function baseTiers(context: TierContext): readonly KeyTier[] {
  return context === "marker" ? ["strict"] : ["strict", "loose"];
}

/** Keyboard-tier forms of at most this many letters must pass the original-token guard (markers). */
export const SHORT_KEYBOARD_FORM = 4;

const L = String.raw`(?<!\p{L})`;
const R = String.raw`(?!\p{L})`;
const compiledCache = new Map<string, RegExp>();

function bounded(source: string) {
  let re = compiledCache.get(source);
  if (!re) {
    re = new RegExp(`${L}(?:${source})${R}`, "gu");
    if (compiledCache.size > 512) compiledCache.clear();
    compiledCache.set(source, re);
  }
  return re;
}

function letterCount(text: string) {
  return text.match(/\p{L}/gu)?.length ?? 0;
}

function keyboardWordsOnly(sources: readonly UnitSource[], from: number, to: number) {
  let cyrillic = false;
  for (let i = from; i < to; i += 1) {
    if (sources[i] === 1) return false;
    if (sources[i] === 2) cyrillic = true;
  }
  return cyrillic;
}

function sentenceHasUzbekLetters(original: string, start: number, end: number) {
  for (const sentence of segmentSentences(original)) {
    if (sentence.end <= start || sentence.start >= end) continue;
    if (hasUzbekCyrillicLetters(original.slice(sentence.start, sentence.end))) return true;
  }
  return false;
}

/** May a keyboard-tier match at [start, end) of the input be used in this context? */
function keyboardAllowed(
  texts: TierTexts,
  pattern: TierPattern,
  context: TierContext,
  matched: string,
  index: number,
  start: number,
  end: number,
) {
  if (texts.lang !== "uz") return false;
  if (!keyboardWordsOnly(texts.keyboard.sources, index, index + matched.length)) return false;
  if (context === "alias") return !sentenceHasUzbekLetters(texts.original, start, end);
  const original = texts.original.slice(start, end);
  if (pattern.keyboardGuard) {
    pattern.keyboardGuard.lastIndex = 0;
    return pattern.keyboardGuard.test(original);
  }
  return letterCount(matched) > SHORT_KEYBOARD_FORM;
}

/** All matches of `pattern` on exactly one tier, with the tier rules applied (no cross-tier merging). */
export function findAtTier(
  input: string | TierTexts,
  pattern: TierPattern,
  tier: KeyTier,
  options: TierMatchOptions,
): TierHit[] {
  const texts = typeof input === "string" ? tierTexts(input) : input;
  const keyText = texts[tier];
  const hits: TierHit[] = [];
  const base = baseTiers(options.context);
  for (const m of keyText.text.matchAll(bounded(pattern[tier]))) {
    const index = m.index ?? 0;
    if (!m[0].length) continue;
    const start = keyText.starts[index];
    const end = keyText.ends[index + m[0].length - 1];
    if (tier === "keyboard" && !keyboardAllowed(texts, pattern, options.context, m[0], index, start, end)) continue;
    hits.push({ tier, start, end, text: texts.original.slice(start, end), aboveBase: !base.includes(tier) });
  }
  return hits;
}

/**
 * strict -> loose -> keyboard: every occurrence keeps the first tier it matched on. Keyboard hits need
 * Cyrillic words only; for aliases also a sentence without ў қ ғ ҳ; short marker forms also the guard.
 */
export function matchTiered(input: string | TierTexts, pattern: TierPattern, options: TierMatchOptions): TierHit[] {
  const texts = typeof input === "string" ? tierTexts(input) : input;
  const accepted: TierHit[] = [];
  for (const tier of KEY_TIERS) {
    for (const hit of findAtTier(texts, pattern, tier, options)) {
      if (accepted.some((other) => hit.start < other.end && other.start < hit.end)) continue;
      accepted.push(hit);
    }
  }
  return accepted.sort((x, y) => x.start - y.start || x.end - y.end);
}

// ------------------------------------------------------------------ suffix-aware alias stems

const PARTICLES = ["mi", "ku", "dir", "çi"];
const CASES = ["ning", "niki", "dagi", "gaça", "kaça", "qaça", "dan", "ni", "ga", "ka", "qa", "da", "gi", "day", "dek"];
const POSSESSIVES = ["imiz", "ingiz", "miz", "ngiz", "lari", "im", "ing", "si", "m", "ng", "i"];
const ELISION: Readonly<Record<string, string>> = {
  şahr: "şahar", örn: "örin", oğz: "oğiz", böyn: "böyin", burn: "burun", öğl: "öğil", qorn: "qorin",
  singl: "singil", köngl: "köngil", bağr: "bağir",
};
const TUTUQ_SUFFIX = new RegExp(String.raw`^(\p{L}{2,})${TUTUQ}(lar\p{L}*|ning|ni|ga|da|dan|dagi|gi|si|i)$`, "u");

/** Candidate stems of one strict-key word. Used only to look words up in a fixed alias set. */
export function stemCandidates(word: string): string[] {
  const out = new Set<string>([word]);
  const heads = [word];
  const hyphen = word.indexOf("-");
  if (hyphen > 0) heads.push(word.slice(0, hyphen)); // telegram-da
  const tutuq = TUTUQ_SUFFIX.exec(word);
  if (tutuq) heads.push(tutuq[1]); // googleʼda, but never maʼlumot -> ma
  for (const head of heads) {
    out.add(head);
    let frontier = [head];
    for (const group of [PARTICLES, CASES, POSSESSIVES, ["lar"]]) {
      const next: string[] = [];
      for (const w of frontier) {
        next.push(w);
        for (const suffix of group) {
          const rest = w.slice(0, -suffix.length);
          if (w.endsWith(suffix) && (rest.length >= (suffix.length === 1 ? 4 : 3) || rest in ELISION)) {
            next.push(rest);
            out.add(rest);
          }
        }
      }
      frontier = next;
    }
  }
  for (const w of [...out]) {
    if (ELISION[w]) out.add(ELISION[w]);
    if (w.endsWith("g")) out.add(`${w.slice(0, -1)}k`); // yuragi -> yurak
    if (w.endsWith("ğ")) out.add(`${w.slice(0, -1)}q`); // qishlogʻi -> qishloq
  }
  return [...out];
}

export function matchesAlias(token: string, aliasKeys: ReadonlySet<string>): boolean {
  return stemCandidates(strictKey(token)).some((candidate) => aliasKeys.has(candidate));
}
