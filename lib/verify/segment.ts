// Coarse boundaries protect entity and attribution windows. Fine boundaries also separate likely claims,
// so a list, a lower-case sentence or a footer cannot silently ride along with a verified first sentence.
// All positions refer to the input string (UTF-16). Scanning, quote pairing and both projections are linear.
export interface SentenceSpan {
  readonly start: number;
  readonly end: number;
}

export interface SentenceBoundary {
  /** Start of the next non-whitespace token. There is no sentinel at either end. */
  readonly pos: number;
  readonly strength: "hard" | "strong" | "weak";
  readonly rule: "line" | "terminal" | "abbreviation" | "semicolon" | "bullet" | "list" | "emoji" | "footer";
}

export interface SegmentedText {
  readonly segments: SentenceSpan[];
  readonly coarse: SentenceSpan[];
  readonly boundaries: SentenceBoundary[];
}

interface Token extends SentenceSpan {
  readonly value: string;
  readonly emoji: boolean;
}

type Cut = Pick<SentenceBoundary, "strength" | "rule">;
const LINE = /[\n\r\u2028\u2029]/u;
const UPPER = /^[\p{Lu}\p{Lt}]/u;
const LOWER = /^\p{Ll}/u;
const STRONG_START = /^[\p{Lu}\p{Lt}\p{Nd}"'«„“‘‹\-–—#@•‣◦▸]/u;
const URL_START = /^(?:https?:\/\/|www\.|[a-z0-9.-]{1,253}\.(?:uz|me|com|net|org|ru|gov|example)[/?#])/iu;
const BULLET = /^[•‣◦▸▪]\uFE0F?$/u;
const EMOJI_STOP = /^[‼⁉❗❓]\uFE0F?$/u;
const LIST_NUMBER = /^(\d{1,2})(?:[.)]|\uFE0F?\u20E3)$/u;
const SIGNATURE = /^(?:#[\p{L}\p{M}\p{N}_'ʻʼ‘’]+|@[a-zA-Z0-9_]+)$/u;
const APOSTROPHES = /[ʻʼ‘’\u0060´]/gu;
// Keep emoji sequences (keycaps, flags, modifiers and families) together, even against a word.
const MARKER = /[;•‣◦▸]+|[\d#*]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*/gu;

/** Also used to mark exact emoji and list-marker spans without changing the user's text. */
export function segmentTokens(text: string) {
  const tokens: Token[] = [];
  function add(start: number, end: number, emoji = false) {
    if (start < end) tokens.push({ start, end, value: text.slice(start, end), emoji });
  }
  for (const word of text.matchAll(/\S+/gu)) {
    const start = word.index;
    let offset = start;
    // A semicolon can be part of a path or query string.
    if (!URL_START.test(word[0])) {
      for (const marker of word[0].matchAll(MARKER)) {
        const position = start + marker.index;
        add(offset, position);
        offset = position + marker[0].length;
        add(position, offset, !/^[;•‣◦▸]/u.test(marker[0]));
      }
    }
    add(offset, start + word[0].length);
  }
  return tokens;
}

// Protect direct speech including internal punctuation if the closing quote is followed by a reporting
// clause on that line. Pairing by quote style bounds the work even with long, unbalanced input.
const CLOSE = new Map([["«", "»"], ["‹", "›"], ["„", "“"], ["“", "”"], ['"', '"'], ["‘", "’"], ["'", "'"]]);
function quotationMask(text: string) {
  const protectedAt = new Uint8Array(text.length);
  const opening = new Map<string, number>();
  for (const { 0: char, index } of text.matchAll(/[\n\r\u2028\u2029«»‹›„“”"‘’']/gu)) {
    if (LINE.test(char)) {
      opening.clear();
      continue;
    }
    if (/^['‘’]$/u.test(char) && /[\p{L}\p{M}]/u.test(text[index - 1] ?? "") && /[\p{L}\p{M}]/u.test(text[index + 1] ?? "")) continue;
    const start = opening.get(char);
    if (start !== undefined) {
      opening.delete(char);
      const tail = text.slice(index + 1, index + 50);
      if (/^(?:,|[^\S\r\n\u2028\u2029]+(?:\p{Ll}|[—–-][ \t]+\p{Ll}))/u.test(tail)) {
        protectedAt.fill(1, start + 1, index + 1);
      }
    } else {
      const close = CLOSE.get(char);
      if (close) opening.set(close, index);
    }
  }
  return protectedAt;
}

// Lower-case forms without the final dot; apostrophes folded to U+0027.
const ABBREVIATIONS = new Set([
  // Uzbek Latin (1995 and 2026)
  "h.k", "t.y", "mln", "mlrd", "trln", "sh", "ch", "ts", "yo", "yu", "ya", "vil", "tum", "ko'ch", "köç",
  "mah", "prof", "akad", "dots",
  // Uzbek Cyrillic
  "ҳ.к", "т.й", "млн", "млрд", "трлн", "ш", "вил", "тум", "кўч", "проф", "акад",
  // Russian
  "т.е", "т.д", "т.п", "т.к", "т.н", "т.ч", "т.о", "гг", "вв", "тыс", "руб", "коп", "ул", "пр", "пл",
  "просп", "зам", "долл", "гл", "им", "доц", "см", "ср", "ст", "стр", "рис", "обл", "р-н", "н.э", "др", "проч", "напр", "англ", "рус",
  "узб", "чел", "кв",
  // English
  "dr", "mr", "mrs", "ms", "st", "jr", "sr", "vs", "etc", "e.g", "i.e", "no", "nos", "inc", "ltd", "co",
  "corp", "gen", "gov", "u.s", "u.k", "u.n", "approx", "est", "jan", "feb", "mar", "apr", "jun", "jul",
  "aug", "sep", "sept", "oct", "nov", "dec", "mt", "ave", "fig", "vol", "pp",
]);

// Some abbreviations can end a sentence. Allow a weak boundary before a plausible new clause,
// never disconnect titles from names, monetary units from numbers or dates from their continuations.
const POSSIBLE_FINAL = new Set(["h.k", "ҳ.к", "т.д", "т.п", "чел", "etc", "inc", "ltd", "corp"]);
const SCALE = /^(?:mln|mlrd|trln|млн|млрд|трлн|тыс)$/u;
const CURRENCY = /^(?:aqsh|ақш|акш|o['ʻʼ‘’]zbekiston|ўзбекистон|узбекистан|сша|рф|usd|eur|uzs|rub|gbp|cny|us|u\.s\.|евро|so['ʻʼ‘’]m|сум|сўм|dollar|доллар|сом|рубл)/iu;

function insideDate(tokens: Token[], i: number) {
  const prev = tokens[i - 1].value;
  const next = tokens[i].value;
  const day = /^(?:0?[1-9]|[12]\d|3[01])\.$/u;
  const month = /^(?:0?[1-9]|1[0-2])\.$/u;
  const year = /^(?:19|20)\d\d(?:[.,]|$)/u;
  if (day.test(prev) && month.test(next) && year.test(tokens[i + 1]?.value ?? "")) return true;
  if (day.test(prev) && /^(?:0?[1-9]|1[0-2])\.(?:19|20)\d\d(?:[.,]|$)/u.test(next)) return true;
  return year.test(next) && (
    (day.test(tokens[i - 2]?.value ?? "") && month.test(prev)) ||
    /^\d{1,2}\.\d{1,2}\.$/u.test(prev)
  );
}

function periodCut(tokens: Token[], i: number, first: number): Cut | null | undefined {
  const prev = tokens[i - 1].value;
  if (URL_START.test(prev)) return;
  const word = prev.slice(-44, -1).toLowerCase().replace(APOSTROPHES, "'").match(/[\p{L}\p{M}.'-]+$/u)?.[0];
  if (!word) return (LIST_NUMBER.test(prev) && i - 1 === first) || insideDate(tokens, i) ? null : undefined;
  const next = tokens[i].value;
  if (UPPER.test(next)) {
    const before = tokens[i - 2]?.value ?? "";
    if (POSSIBLE_FINAL.has(word) ||
        (SCALE.test(word) && !CURRENCY.test(next)) ||
        (word === "st" && /^(?:It|The|We|He|She|They|This)$/u.test(next)) ||
        (word === "им" && (/^(?:Он|Она|Они|Мы|Вы|Это)$/u.test(next) || /(?:ли|ла|ло|ил|ал|ул|ёт|ут|ет|ат)$/iu.test(before))) ||
        (word === "no" && !/^(?:article|section|law|order|decree)$/iu.test(before)) ||
        (word === "г" && /^\d{4}$/u.test(before) && i - first > 3) ||
        (/^\p{L}$/u.test(word) && /^(?:vitamin|витамин|class|sinf|класс)$/iu.test(before))) {
      return { strength: "weak", rule: "abbreviation" };
    }
  }
  if (ABBREVIATIONS.has(word) || /^(?:\p{L}|sh|ch)(?:\.\p{L})*$/u.test(word)) return null;
}

// Only soften a single line break with positive evidence of a continuation. A blank line, a heading,
// a list or a new sentence always wins. No rule depends on the locale or a provider prediction.
function isWrap(gap: string, prev: string, next: string) {
  return LOWER.test(next) && !/[\n\r\u2028\u2029].*[\n\r\u2028\u2029]/u.test(gap.replaceAll("\r\n", "\n")) &&
    !/[.!?…;:]$/u.test(prev) && (
      /^(?:bank|banki|vazirligi|hokimligi|qo[ʻʼ‘’']mitasi|агентлиги|банк|банки|вазирлиги|ҳокимлиги|министерство)$/iu.test(prev) ||
      /^(?:from|until|to|with|by|for|on|in|of|проект|план|предложение|решение|заявление|по|на|для|из)$/u.test(next)
    );
}

function terminalCut(tokens: Token[], i: number, first: number, spaced: boolean): Cut | null {
  const prev = tokens[i - 1];
  const next = tokens[i];
  if (/^;+$/u.test(prev.value)) return { strength: "weak", rule: "semicolon" };
  const emojiStop = EMOJI_STOP.test(prev.value);
  if (emojiStop && i === first + 1) return null; // an attention marker at the start
  if (EMOJI_STOP.test(next.value)) return null;
  if (!spaced && !emojiStop && !next.emoji && !BULLET.test(next.value)) return null;
  const suffix = prev.value.slice(-64).match(/([.!?…]+)(["'»”’›)\]]*)$/u);
  if (!suffix && !emojiStop) return null;
  if (LOWER.test(next.value) && (suffix?.[2] || /^(?:degan|деган|deb|деб)$/u.test(next.value))) return null;
  if (/^[—–-]$/u.test(next.value) && LOWER.test(tokens[i + 1]?.value ?? "")) return null;
  if (suffix && /…|\.{2}/u.test(suffix[1]) && (LOWER.test(next.value) || suffix[1] === prev.value)) return null;
  if (suffix?.[1] === "." && !suffix[2]) {
    const cut = periodCut(tokens, i, first);
    if (cut !== undefined) return cut;
  }
  if (STRONG_START.test(next.value) || next.emoji || URL_START.test(next.value)) {
    return { strength: "strong", rule: "terminal" };
  }
  return LOWER.test(next.value) ? { strength: "weak", rule: "terminal" } : null;
}

function inlineCut(tokens: Token[], i: number, first: number, tail: boolean, spaced: boolean): Cut | null {
  const prev = tokens[i - 1];
  const token = tokens[i];
  const next = tokens[i + 1];
  if (tail && !SIGNATURE.test(prev.value) && !prev.emoji && !prev.value.endsWith(":")) {
    return { strength: "weak", rule: "footer" };
  }
  if (!next && !prev.emoji) return null;
  const list = token.value.match(LIST_NUMBER);
  if (list) {
    const start = tokens[first].value.match(LIST_NUMBER);
    return spaced && start && Number(list[1]) === Number(start[1]) + 1 ? { strength: "weak", rule: "list" } : null;
  }
  if (BULLET.test(token.value)) return { strength: "weak", rule: "bullet" };
  if (!spaced || i < first + 2) return null;
  if (prev.emoji && !token.emoji && UPPER.test(token.value)) {
    const left = tokens[i - 2];
    if (left.end === prev.start && i >= first + 4) return { strength: "weak", rule: "emoji" };
  }
  if (!token.emoji || !next || EMOJI_STOP.test(token.value) || prev.emoji || next.emoji || SIGNATURE.test(next.value)) return null;
  if (token.value === tokens[first].value || /^[📌👉🔗⚡🔴🔹✅➖📈📉]/u.test(token.value) ||
      /(?:di|moqda|yapti|ди|моқда|япти|[а-яё]ли|[а-яё]тся|\d:\d{1,2})$/iu.test(prev.value)) {
    return { strength: "weak", rule: "emoji" };
  }
  return null;
}

// The only unbounded lookahead (a run of trailing hashtags or handles) is resolved once, backwards.
function findBoundaries(text: string) {
  const tokens = segmentTokens(text);
  const protectedAt = quotationMask(text);
  const footer = new Uint8Array(tokens.length);
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (SIGNATURE.test(tokens[i].value) && (!tokens[i + 1] || footer[i + 1] ||
        LINE.test(text.slice(tokens[i].end, tokens[i + 1].start)))) footer[i] = 1;
  }
  const boundaries: SentenceBoundary[] = [];
  let first = 0;
  for (let i = 1; i < tokens.length; i++) {
    const prev = tokens[i - 1];
    const curr = tokens[i];
    if (protectedAt[curr.start]) continue;
    const gap = text.slice(prev.end, curr.start);
    let cut: Cut | null;
    if (LINE.test(gap)) {
      cut = isWrap(gap, prev.value, curr.value) ? null : { strength: "hard", rule: "line" };
    } else {
      cut = terminalCut(tokens, i, first, !!gap) ?? inlineCut(tokens, i, first, !!footer[i], !!gap);
    }
    if (cut) {
      boundaries.push({ pos: curr.start, ...cut });
      first = i;
    }
  }
  return boundaries;
}

function spans(text: string, boundaries: SentenceBoundary[], include: (b: SentenceBoundary) => boolean) {
  const result: SentenceSpan[] = [];
  let start = text.search(/\S/u);
  if (start < 0) return result;
  function add(pos: number) {
    let end = pos;
    while (end > start && /\s/u.test(text[end - 1])) end--;
    if (end > start) result.push({ start, end });
    start = pos;
  }
  for (const boundary of boundaries) if (include(boundary)) add(boundary.pos);
  add(text.length);
  return result;
}

/** Every coarse boundary is a fine boundary at exactly the same UTF-16 offset. */
export function segmentText(text: string): SegmentedText {
  const boundaries = findBoundaries(text);
  return {
    segments: spans(text, boundaries, () => true),
    coarse: spans(text, boundaries, (b) => b.strength !== "weak"),
    boundaries,
  };
}

/** Legacy keyboard callers also expect semicolons to split. New consumers choose a view via segmentText. */
export function segmentSentences(text: string): SentenceSpan[] {
  return spans(text, findBoundaries(text), (b) => b.strength !== "weak" || b.rule === "semicolon");
}

export function sentenceTexts(text: string): string[] {
  return segmentSentences(text).map((span) => text.slice(span.start, span.end));
}
