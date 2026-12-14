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
  if (!CYRILLIC.test(token) || !/\p{Script=Latin}/u.test(token)) return token;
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
  // A single Cyrillic run cannot contain Latin lookalikes or apostrophe input variants.
  // Preserve the second pass over the transliteration (ъ, ў and ғ can introduce marks).
  if (/^[а-яёўқғҳА-ЯЁЎҚҒҲ]+$/u.test(token)) {
    return latin1995ToLatin2026(cyrRunToLatin(token)).toLowerCase();
  }
  if (/^[a-zA-Z]+$/u.test(token)) {
    const lower = token.toLowerCase();
    return ortho === "2026" ? lower : lower.replace(/sh/gu, "ş").replace(/ch/gu, "ç");
  }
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

// Acronyms are letter sequences, not words: each letter is transliterated on its own, to Latin 1995 letters.
const SURFACE_LETTERS: Readonly<Record<string, string>> = {
  ...CYR_LAT,
  ц: "ts",
  е: "e",
  ъ: "",
  ь: "",
  ş: "sh",
  ç: "ch",
  ö: `o${TURNED_COMMA}`,
  ğ: `g${TURNED_COMMA}`,
};

function surfaceToken(token: string): string {
  let out = "";
  for (const c of normalizeApostrophes(foldConfusables(foldMixedScript(token)))) {
    const lower = c.toLowerCase();
    out += SURFACE_LETTERS[lower] ?? lower;
  }
  return out;
}

/**
 * Surface key, for acronyms (ALGORITHM.md §16.4): every letter transliterated on its own, with no context rules,
 * lower-cased. ИИВ = IIV and ЎРҚ = OʻRQ = ÖRQ, while СБ (sb) ≠ ЦБ (tsb) and СИК ≠ ЦИК: the strict key merges
 * those pairs because a word-initial Ц becomes s.
 */
export function surfaceKey(text: string): string {
  const t = text.replace(/´/gu, "'").normalize("NFKC");
  return t.replace(TOKEN_RE, memoized(surfaceToken)).normalize("NFC");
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
  /** The only context the pattern may be matched in. */
  readonly role: TierContext;
  readonly strict: string;
  readonly loose: string;
  readonly keyboard: string;
  /**
   * Marker patterns: checked against the original text of every keyboard-tier hit (й[уў][кқ] for йўқ, §6.1:
   * short forms of at most SHORT_KEYBOARD_FORM letters need one); false when no keyboard hit can be that short,
   * which the constructor proves from the keyboard form. Alias patterns: always false.
   */
  readonly keyboardGuard: RegExp | false;
}

export interface TierPatternOptions {
  /** "marker" by default in tierPattern, "alias" by default in literalPattern. */
  readonly role?: TierContext;
  /**
   * Required for marker patterns, so that a forgotten guard fails when the module loads instead of silently
   * dropping short keyboard markers at run time: a RegExp (tested on the original text of every keyboard hit),
   * or false when the keyboard form can never be SHORT_KEYBOARD_FORM letters or shorter (checked). Alias
   * patterns take none.
   */
  readonly keyboardGuard?: RegExp | false;
  /** Explicit loose-tier synonyms, e.g. { hafta: ["xafta"] }; the only hand-written variants allowed. */
  readonly looseSynonyms?: Readonly<Record<string, readonly string[]>>;
}

/** Keyboard-tier forms of at most this many letters must pass the original-token guard (markers). */
export const SHORT_KEYBOARD_FORM = 4;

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

// ---- regular-expression sources: tokens, derived forms, shortest match

type RegexToken =
  | { readonly kind: "char" | "escape" | "class" | "close" | "alt" | "assertion" | "dot"; readonly text: string }
  | { readonly kind: "open"; readonly text: string; readonly zeroWidth: boolean }
  | { readonly kind: "quantifier"; readonly text: string; readonly min: number };

/** End of the escape at `at`: \p{…}, \u{…}, \uXXXX, \xHH, \k<…>, \cX, \1, or a backslash and one character. */
function escapeEnd(source: string, at: number): number {
  const next = source[at + 1];
  if (next === undefined) return source.length;
  const through = (closer: string) => {
    const close = source.indexOf(closer, at + 2);
    return close < 0 ? source.length : close + 1;
  };
  if ((next === "p" || next === "P" || next === "u") && source[at + 2] === "{") return through("}");
  if (next === "k" && source[at + 2] === "<") return through(">");
  if (next === "u") return Math.min(source.length, at + 6);
  if (next === "x") return Math.min(source.length, at + 4);
  if (next === "c") return Math.min(source.length, at + 3);
  if (/\d/u.test(next)) {
    let end = at + 2;
    while (end < source.length && /\d/u.test(source[end])) end += 1;
    return end;
  }
  return at + 1 + String.fromCodePoint(source.codePointAt(at + 1) ?? 0).length;
}

/** End of the character class at `at` (a ] right after [ or [^ closes it, as in JavaScript). */
function classEnd(source: string, at: number): number {
  let i = at + 1;
  if (source[i] === "^") i += 1;
  while (i < source.length) {
    if (source[i] === "\\") i = escapeEnd(source, i);
    else if (source[i] === "]") return i + 1;
    else i += 1;
  }
  return source.length;
}

const QUANTIFIER = /(?:[?*+]|\{(\d+)(?:,\d*)?\})\??/uy;
// (?: and the modifier groups of ES2025, (?i:…) and (?-i:…): groups that consume text.
const PLAIN_GROUP = /\(\?[a-z]*(?:-[a-z]+)?:/uy;

/** Tokens of a regular-expression source for the u flag (the source has already compiled). */
function tokenizeRegExp(source: string): RegexToken[] {
  const tokens: RegexToken[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    let end = i + 1;
    let token: RegexToken;
    QUANTIFIER.lastIndex = i;
    const quantifier = "?*+{".includes(c) ? QUANTIFIER.exec(source) : null;
    if (c === "\\") {
      end = escapeEnd(source, i);
      token = { kind: "escape", text: source.slice(i, end) };
    } else if (c === "[") {
      end = classEnd(source, i);
      token = { kind: "class", text: source.slice(i, end) };
    } else if (c === "(") {
      const lookaround = ["(?=", "(?!", "(?<=", "(?<!"].find((opener) => source.startsWith(opener, i));
      PLAIN_GROUP.lastIndex = i;
      const plain = PLAIN_GROUP.exec(source);
      if (lookaround) end = i + lookaround.length;
      else if (plain) end = i + plain[0].length;
      else if (source.startsWith("(?<", i)) end = source.indexOf(">", i) + 1 || source.length; // the name stays as written
      token = { kind: "open", text: source.slice(i, end), zeroWidth: lookaround !== undefined };
    } else if (c === ")" || c === "|" || c === "^" || c === "$" || c === ".") {
      token = { kind: c === ")" ? "close" : c === "|" ? "alt" : c === "." ? "dot" : "assertion", text: c };
    } else if (quantifier) {
      end = i + quantifier[0].length;
      token = { kind: "quantifier", text: quantifier[0], min: c === "+" ? 1 : c === "{" ? Number(quantifier[1]) : 0 };
    } else {
      const char = String.fromCodePoint(source.codePointAt(i) ?? 0);
      end = i + char.length;
      token = { kind: "char", text: char };
    }
    tokens.push(token);
    i = end;
  }
  return tokens;
}

/** The atoms of a class token: single characters and escapes, without the brackets and a leading ^. */
function classAtoms(classText: string): string[] {
  const atoms: string[] = [];
  const end = classText.endsWith("]") ? classText.length - 1 : classText.length;
  let i = classText.startsWith("[^") ? 2 : 1;
  while (i < end) {
    const next = classText[i] === "\\" ? escapeEnd(classText, i) : i + String.fromCodePoint(classText.codePointAt(i) ?? 0).length;
    atoms.push(classText.slice(i, Math.min(next, end)));
    i = next;
  }
  return atoms;
}

function escapedCodePoint(escape: string): number | null {
  const hex = /^\\(?:u\{([\dA-Fa-f]+)\}|u([\dA-Fa-f]{4})|x([\dA-Fa-f]{2}))$/u.exec(escape);
  return hex ? parseInt(hex[1] ?? hex[2] ?? hex[3], 16) : null;
}

const CONTROL_ESCAPES: Readonly<Record<string, number>> = { t: 9, n: 10, v: 11, f: 12, r: 13, b: 8, "0": 0 };

/** The one code point a class atom stands for, or null (\d, \p{…}: a set, not a code point). */
function atomCodePoint(atom: string): number | null {
  if (!atom.startsWith("\\")) return atom.codePointAt(0) ?? null;
  const hex = escapedCodePoint(atom);
  if (hex !== null) return hex;
  if (atom.length !== 2) return /^\\c[A-Za-z]$/u.test(atom) ? (atom.charCodeAt(2) % 32) : null;
  if (atom[1] in CONTROL_ESCAPES) return CONTROL_ESCAPES[atom[1]];
  return /[\^$\\.*+?()[\]{}|/-]/u.test(atom[1]) ? atom.charCodeAt(1) : null;
}

type ClassMember =
  | { readonly kind: "atom"; readonly atom: string }
  | { readonly kind: "range"; readonly from: number | null; readonly to: number | null };

/** The members of a class token: atoms and ranges (a-z). */
function classMembers(classText: string): ClassMember[] {
  const atoms = classAtoms(classText);
  const members: ClassMember[] = [];
  for (let k = 0; k < atoms.length; k += 1) {
    if (atoms[k + 1] === "-" && k + 2 < atoms.length) {
      members.push({ kind: "range", from: atomCodePoint(atoms[k]), to: atomCodePoint(atoms[k + 2]) });
      k += 2;
    } else {
      members.push({ kind: "atom", atom: atoms[k] });
    }
  }
  return members;
}

// Letters that looseKey or keyboardKey rewrite. A class is copied as written, so on the loose and keyboard tiers
// it would look for a letter those texts no longer contain ([şs], [^h]); written as an escape (\u015F) the
// letter would slip past the rewrite of literal letters.
const REWRITTEN_LETTER = /[öğşçʼqhÖĞŞÇ]/u;
const SPELLED_OUT = [..."öğşçʼÖĞŞÇ"].map((letter) => letter.codePointAt(0) ?? 0);
const KEYBOARD_REPLACEMENT: readonly (readonly [number, number])[] = [
  [0x68, 0x78], // h -> x
  [0x71, 0x6b], // q -> k
];

function isRewrittenLetter(atom: string) {
  const codePoint = atomCodePoint(atom);
  return codePoint !== null && REWRITTEN_LETTER.test(String.fromCodePoint(codePoint));
}

/** A range that holds a rewritten letter: ö ğ ş ç ʼ at all, h without x or q without k ([a-z] is fine). */
function rangeHoldsRewrittenLetter(from: number | null, to: number | null) {
  if (from === null || to === null) return true; // cannot be checked: refused
  const holds = (codePoint: number) => from <= codePoint && codePoint <= to;
  return SPELLED_OUT.some(holds) || KEYBOARD_REPLACEMENT.some(([letter, replacement]) => holds(letter) && !holds(replacement));
}

function checkRewrittenLetters(tokens: readonly RegexToken[]) {
  for (const token of tokens) {
    if (token.kind === "class") {
      const bad = classMembers(token.text).some((member) =>
        member.kind === "atom" ? isRewrittenLetter(member.atom) : rangeHoldsRewrittenLetter(member.from, member.to),
      );
      if (bad) throw new Error("Tier patterns must not put ö ğ ş ç ʼ q h inside a character class.");
    }
    if (token.kind === "escape" && isRewrittenLetter(token.text)) {
      throw new Error("Tier patterns must write ö ğ ş ç ʼ q h as letters, not as escapes.");
    }
  }
}

/**
 * Rewrites the literal letters of a strict source with a key function (looseKey, keyboardKey). Escapes, classes,
 * group names and quantifiers are copied as written; a letter that becomes several letters or none (ş -> sh,
 * ʼ -> nothing) is wrapped in a non-capturing group when a quantifier follows, so the quantifier keeps its operand.
 */
function deriveSource(tokens: readonly RegexToken[], fold: (text: string) => string): string {
  let out = "";
  tokens.forEach((token, at) => {
    if (token.kind !== "char") {
      out += token.text;
      return;
    }
    const folded = fold(token.text);
    const quantified = tokens[at + 1]?.kind === "quantifier";
    out += folded !== token.text && quantified && [...folded].length !== 1 ? `(?:${folded})` : folded;
  });
  return out;
}

const LETTER_PROPERTY_ESCAPE =
  /^\\p\{(?:L|Letter|LC|Cased_Letter|Lu|Uppercase_Letter|Ll|Lowercase_Letter|Lt|Titlecase_Letter|Lm|Modifier_Letter|Lo|Other_Letter)\}$/u;

function escapeIsLetter(escape: string) {
  if (LETTER_PROPERTY_ESCAPE.test(escape)) return true;
  const codePoint = escapedCodePoint(escape);
  return codePoint !== null && LETTER.test(String.fromCodePoint(codePoint));
}

/** True when a class only ever matches letters: not negated, every member a letter, ranges letter-only. */
function classIsLetters(classText: string) {
  if (classText.startsWith("[^")) return false;
  const members = classMembers(classText);
  if (!members.length) return false;
  return members.every((member) => {
    if (member.kind === "atom") return member.atom.startsWith("\\") ? escapeIsLetter(member.atom) : LETTER.test(member.atom);
    const { from, to } = member;
    if (from === null || to === null || to < from || to - from > 0x3000) return false;
    for (let codePoint = from; codePoint <= to; codePoint += 1) {
      if (!LETTER.test(String.fromCodePoint(codePoint))) return false;
    }
    return true;
  });
}

/** A lower bound on the letters in any match of `source` (0 where unsure, the safe side for the guard rule). */
function minLetters(source: string): number {
  const tokens = tokenizeRegExp(source);
  let at = 0;
  const alternation = (): number => {
    let best = sequence();
    while (tokens[at]?.kind === "alt") {
      at += 1;
      best = Math.min(best, sequence());
    }
    return best;
  };
  const sequence = (): number => {
    let total = 0;
    while (at < tokens.length && tokens[at].kind !== "alt" && tokens[at].kind !== "close") {
      let letters = atom();
      for (let next = tokens[at]; next?.kind === "quantifier"; next = tokens[at]) {
        letters *= next.min;
        at += 1;
      }
      total += letters;
    }
    return total;
  };
  const atom = (): number => {
    const token = tokens[at];
    at += 1;
    switch (token.kind) {
      case "char":
        return LETTER.test(token.text) ? 1 : 0;
      case "escape":
        return escapeIsLetter(token.text) ? 1 : 0;
      case "class":
        return classIsLetters(token.text) ? 1 : 0;
      case "open": {
        const inner = alternation();
        if (tokens[at]?.kind === "close") at += 1;
        return token.zeroWidth ? 0 : inner;
      }
      default:
        return 0; // ., ^, $, a back-reference: possibly no letter
    }
  };
  return alternation();
}

function resolveGuard(role: TierContext, guard: RegExp | false | undefined, keyboard: string): RegExp | false {
  if (role !== "marker" && role !== "alias") throw new TypeError(`Unknown tier pattern role: ${String(role)}.`);
  if (guard !== undefined && guard !== false && !(guard instanceof RegExp)) {
    throw new TypeError("keyboardGuard must be a RegExp or false.");
  }
  if (role === "alias") {
    if (guard) throw new Error("Alias tier patterns take no keyboardGuard: their keyboard tier depends on the sentence (§6.1).");
    return false;
  }
  if (guard === undefined) {
    throw new Error(
      `Marker tier pattern /${keyboard}/: state keyboardGuard, a RegExp for short keyboard forms or false when there are none (§6.1).`,
    );
  }
  if (guard === false) {
    const shortest = minLetters(keyboard);
    if (shortest <= SHORT_KEYBOARD_FORM) {
      throw new Error(
        `Marker tier pattern /${keyboard}/ can match ${shortest} letters on the keyboard tier; short forms need a keyboardGuard (§6.1).`,
      );
    }
  }
  return guard;
}

/**
 * A tier pattern from a regular-expression source in strict form (lower-case Latin 2026). The loose and keyboard
 * forms are derived with looseKey and keyboardKey, letter by letter, outside escapes and classes; Uzbek letters,
 * q and h inside a character class are rejected (their rewrite would change the class). Marker patterns (the
 * default role) must state keyboardGuard.
 */
export function tierPattern(strictSource: string, options: TierPatternOptions = {}): TierPattern {
  const role = options.role ?? "marker";
  const strict = compileCheck(strictSource);
  const tokens = tokenizeRegExp(strict);
  checkRewrittenLetters(tokens);
  const loose = compileCheck(applySynonyms(deriveSource(tokens, looseKey), options.looseSynonyms));
  const keyboard = compileCheck(deriveSource(tokens, keyboardKey));
  return Object.freeze({ role, strict, loose, keyboard, keyboardGuard: resolveGuard(role, options.keyboardGuard, keyboard) });
}

function literalSource(key: string) {
  return key
    .trim()
    .split(/\s+/u)
    .map((part) => escapeRegExp(part))
    .join(String.raw`\s+`);
}

/**
 * A tier pattern for a literal phrase (an alias, a hook, a quote; role "alias" by default): every form comes
 * from the key functions. A literal marker (role "marker") must state keyboardGuard like tierPattern.
 */
export function literalPattern(
  phrase: string,
  lang: Lang = "uz",
  options: Pick<TierPatternOptions, "role" | "keyboardGuard"> = {},
): TierPattern {
  const role = options.role ?? "alias";
  const strict = strictKey(phrase, lang);
  const keyboard = literalSource(keyboardKey(strict));
  return Object.freeze({
    role,
    strict: literalSource(strict),
    loose: literalSource(looseKey(strict)),
    keyboard,
    keyboardGuard: resolveGuard(role, options.keyboardGuard, keyboard),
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
  /** Must equal the pattern's role. */
  readonly context: TierContext;
}

/** Base tiers: strict for markers; strict and loose for aliases, hooks and quote restoration. */
export function baseTiers(context: TierContext): readonly KeyTier[] {
  return context === "marker" ? ["strict"] : ["strict", "loose"];
}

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

interface SentenceIndex {
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  /** Per sentence: does it contain ў қ ғ ҳ? */
  readonly uzbek: readonly boolean[];
}

// The input is segmented once per TierTexts, not once per hit: a 60 000-character page can hold thousands of
// alias hits (ALGORITHM.md §9.3, §10.2), and the matcher runs synchronously next to the deadline timers (§20.5).
const SENTENCE_INDEXES = new WeakMap<TierTexts, SentenceIndex>();

function sentenceIndex(texts: TierTexts): SentenceIndex {
  let index = SENTENCE_INDEXES.get(texts);
  if (!index) {
    const spans = segmentSentences(texts.original);
    index = {
      starts: spans.map((span) => span.start),
      ends: spans.map((span) => span.end),
      uzbek: spans.map((span) => hasUzbekCyrillicLetters(texts.original.slice(span.start, span.end))),
    };
    SENTENCE_INDEXES.set(texts, index);
  }
  return index;
}

/** Does a sentence that overlaps [start, end) contain ў қ ғ ҳ? Binary search on the sorted, disjoint sentences. */
function sentenceHasUzbekLetters(texts: TierTexts, start: number, end: number) {
  const { starts, ends, uzbek } = sentenceIndex(texts);
  let low = 0;
  let high = ends.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (ends[middle] <= start) low = middle + 1;
    else high = middle;
  }
  for (let i = low; i < starts.length && starts[i] < end; i += 1) if (uzbek[i]) return true;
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
  if (context === "alias") return !sentenceHasUzbekLetters(texts, start, end);
  // Markers: any Cyrillic word. A pattern with a guard checks every keyboard hit against the original text;
  // keyboardGuard false is only accepted when the constructor proved that no hit is short.
  if (pattern.keyboardGuard === false) return letterCount(matched) > SHORT_KEYBOARD_FORM;
  pattern.keyboardGuard.lastIndex = 0;
  return pattern.keyboardGuard.test(texts.original.slice(start, end));
}

function checkContext(pattern: TierPattern, context: TierContext) {
  if (pattern.role !== context) {
    throw new TypeError(`A ${String(pattern.role)} tier pattern cannot be matched in the ${context} context.`);
  }
}

/**
 * Hits on one tier. With `taken` (matchTiered) a span that overlaps an accepted span of an earlier tier, or an
 * earlier hit of this tier, is skipped before any tier rule runs.
 */
function scanTier(
  texts: TierTexts,
  pattern: TierPattern,
  tier: KeyTier,
  context: TierContext,
  taken?: (start: number, end: number) => boolean,
): TierHit[] {
  const keyText = texts[tier];
  const hits: TierHit[] = [];
  const aboveBase = !baseTiers(context).includes(tier);
  let lastEnd = -1;
  for (const m of keyText.text.matchAll(bounded(pattern[tier]))) {
    const index = m.index ?? 0;
    if (!m[0].length) continue;
    const start = keyText.starts[index];
    const end = keyText.ends[index + m[0].length - 1];
    if (taken && (start < lastEnd || taken(start, end))) continue;
    if (tier === "keyboard" && !keyboardAllowed(texts, pattern, context, m[0], index, start, end)) continue;
    hits.push({ tier, start, end, text: texts.original.slice(start, end), aboveBase });
    lastEnd = end;
  }
  return hits;
}

/** All matches of `pattern` on exactly one tier, with the tier rules applied (no cross-tier merging). */
export function findAtTier(
  input: string | TierTexts,
  pattern: TierPattern,
  tier: KeyTier,
  options: TierMatchOptions,
): TierHit[] {
  checkContext(pattern, options.context);
  return scanTier(typeof input === "string" ? tierTexts(input) : input, pattern, tier, options.context);
}

/** Does [start, end) overlap a hit of `sorted` (sorted by start and pairwise disjoint, so sorted by end too)? */
function overlapsAccepted(sorted: readonly TierHit[], start: number, end: number) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (sorted[middle].end <= start) low = middle + 1;
    else high = middle;
  }
  return low < sorted.length && sorted[low].start < end;
}

function mergeByStart(a: readonly TierHit[], b: readonly TierHit[]): TierHit[] {
  const out: TierHit[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (j >= b.length || (i < a.length && (a[i].start - b[j].start || a[i].end - b[j].end) <= 0)) out.push(a[i++]);
    else out.push(b[j++]);
  }
  return out;
}

/**
 * strict -> loose -> keyboard: every occurrence keeps the first tier it matched on. Keyboard hits need
 * Cyrillic words only; for aliases also a sentence without ў қ ғ ҳ; short marker forms also the guard.
 * A span already taken on an earlier tier is skipped before the keyboard rules run.
 */
export function matchTiered(input: string | TierTexts, pattern: TierPattern, options: TierMatchOptions): TierHit[] {
  checkContext(pattern, options.context);
  const texts = typeof input === "string" ? tierTexts(input) : input;
  let accepted: TierHit[] = [];
  for (const tier of KEY_TIERS) {
    const taken = (start: number, end: number) => overlapsAccepted(accepted, start, end);
    accepted = mergeByStart(accepted, scanTier(texts, pattern, tier, options.context, taken));
  }
  return accepted;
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
