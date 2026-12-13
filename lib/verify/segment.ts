// Deterministic sentence segmentation (ALGORITHM.md §6.1 item 4, design-A §3.2).
//
// Intl.Segmenter is deliberately not used: its sentence boundaries depend on the ICU version, which differs
// between Node and browsers, and the client recomputes coverage from the same spans. The rules:
// - split after a run of . ! ? … (plus closing quotes or brackets) when whitespace follows and the next
//   character is an upper-case letter, a digit, an opening quote or a dash;
// - split at every line break and after every semicolon;
// - never split after an abbreviation (va h.k., t.y., т.е., г., млн., mlrd., Dr., ...), an initial
//   (A. Navoiy, Sh. Mirziyoyev) or a list number at the start of a sentence (1. Birinchi band).
// Decimals (3.5), dates (12.12.2026) and URLs have no whitespace after their dots, so they never split.
// JavaScript \b is ASCII-only, so no rule here relies on it.
//
// Pure module: no I/O, no environment.

export interface SentenceSpan {
  /** UTF-16 offsets in the input text, trimmed of surrounding whitespace. */
  readonly start: number;
  readonly end: number;
}

const TERMINAL = /[.!?…]/u;
const CLOSERS = new Set(['"', "'", "»", "”", "’", "›", ")", "]"]);
const LINE_BREAK = /[\n\r\u{2028}\u{2029}]/u;
const HORIZONTAL_SPACE = /[^\S\n\r\u{2028}\u{2029}]/u;
const SENTENCE_START = /[\p{Lu}\p{Lt}\p{Nd}"'«„“‘‹\-–—]/u;
const WORD_CHAR = /[\p{L}\p{M}.'ʻʼ‘’`´-]/u;
const APOSTROPHE_VARIANTS = /[ʻʼ‘’`´]/gu;

// Lower-case forms without the final dot; apostrophes folded to U+0027.
const ABBREVIATIONS = new Set([
  // Uzbek Latin (1995 and 2026)
  "h.k", "t.y", "mln", "mlrd", "trln", "sh", "ch", "ts", "yo", "yu", "ya", "vil", "tum", "ko'ch", "köç",
  "prof", "akad", "dots",
  // Uzbek Cyrillic
  "ҳ.к", "т.й", "млн", "млрд", "трлн", "ш", "вил", "тум", "кўч", "проф", "акад",
  // Russian
  "т.е", "т.д", "т.п", "т.к", "т.н", "т.ч", "т.о", "гг", "вв", "тыс", "руб", "коп", "ул", "пр", "пл",
  "им", "доц", "см", "ср", "ст", "стр", "рис", "обл", "р-н", "н.э", "др", "проч", "напр", "англ", "рус",
  "узб", "чел", "кв",
  // English
  "dr", "mr", "mrs", "ms", "st", "jr", "sr", "vs", "etc", "e.g", "i.e", "no", "nos", "inc", "ltd", "co",
  "corp", "gen", "gov", "u.s", "u.k", "u.n", "approx", "est", "jan", "feb", "mar", "apr", "jun", "jul",
  "aug", "sep", "sept", "oct", "nov", "dec", "mt", "ave", "fig", "vol", "pp",
]);

function letterCount(text: string) {
  return text.match(/\p{L}/gu)?.length ?? 0;
}

/** Is the single dot at `dot` part of an abbreviation, an initial or a leading list number? */
function dotIsNotABoundary(text: string, sentenceStart: number, dot: number): boolean {
  let wordStart = dot;
  while (wordStart > sentenceStart && WORD_CHAR.test(text[wordStart - 1])) wordStart -= 1;
  const word = text.slice(wordStart, dot);
  if (word) {
    if (letterCount(word) === 1) return true; // A. Navoiy, Ш. Мирзиёев, y., г.
    if (ABBREVIATIONS.has(word.toLowerCase().replace(APOSTROPHE_VARIANTS, "'"))) return true;
    return false;
  }
  // A list number (1. 2. 10.) that opens the sentence.
  let digitsStart = dot;
  while (digitsStart > sentenceStart && /\d/u.test(text[digitsStart - 1])) digitsStart -= 1;
  const digits = dot - digitsStart;
  if (digits < 1 || digits > 2) return false;
  return text.slice(sentenceStart, digitsStart).trim() === "";
}

function pushTrimmed(spans: SentenceSpan[], text: string, start: number, end: number) {
  let s = start;
  let e = end;
  while (s < e && /\s/u.test(text[s])) s += 1;
  while (e > s && /\s/u.test(text[e - 1])) e -= 1;
  if (e > s) spans.push({ start: s, end: e });
}

/** Splits `text` into sentence spans (UTF-16 offsets into `text`). */
export function segmentSentences(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  let sentenceStart = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (LINE_BREAK.test(c)) {
      pushTrimmed(spans, text, sentenceStart, i);
      sentenceStart = i + 1;
      i += 1;
      continue;
    }
    if (c === ";") {
      pushTrimmed(spans, text, sentenceStart, i + 1);
      sentenceStart = i + 1;
      i += 1;
      continue;
    }
    if (!TERMINAL.test(c)) {
      i += 1;
      continue;
    }
    let runEnd = i;
    while (runEnd < text.length && TERMINAL.test(text[runEnd])) runEnd += 1;
    let closersEnd = runEnd;
    while (closersEnd < text.length && CLOSERS.has(text[closersEnd])) closersEnd += 1;
    let next = closersEnd;
    while (next < text.length && HORIZONTAL_SPACE.test(text[next])) next += 1;
    const boundary =
      next > closersEnd &&
      next < text.length &&
      SENTENCE_START.test(text[next]) &&
      !(runEnd === i + 1 && c === "." && dotIsNotABoundary(text, sentenceStart, i));
    if (boundary) {
      pushTrimmed(spans, text, sentenceStart, closersEnd);
      sentenceStart = closersEnd;
      i = next;
      continue;
    }
    i = runEnd;
  }
  pushTrimmed(spans, text, sentenceStart, text.length);
  return spans;
}

/** The sentence texts, for tests and diagnostics. */
export function sentenceTexts(text: string): string[] {
  return segmentSentences(text).map((span) => text.slice(span.start, span.end));
}
