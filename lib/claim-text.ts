/** Harmless formatting equivalence only: never case-fold, reorder or rewrite words. */
function canonicalText(text: string) {
  return text.normalize("NFC").replace(/\s+/gu, " ").trim();
}

// How a mark was typed, not what it means: any apostrophe for any apostrophe (o' oʻ o‘), any double quote
// for any, any dash for any. Always one character for one character and never a deletion, so "-5" cannot
// match "5" and "o't" cannot match "ot". Commas and points, letters and digits are never folded.
const LOOKALIKES: readonly [RegExp, string][] = [
  [/[’‘ʻʼ`´ʹ′]/gu, "'"],
  [/[“”„‟«»]/gu, "\""],
  [/[‐‑‒–—―−]/gu, "-"],
];
function folded(text: string) {
  return LOOKALIKES.reduce((value, [marks, plain]) => value.replace(marks, plain), text);
}

/** Map normalized characters back to the actual contiguous original passage. */
function canonicalSpan(text: string, needle: string): string | null {
  const characters: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  for (const { segment, index } of segmenter.segment(text)) {
    const end = index + segment.length;
    if (/^\s+$/u.test(segment)) {
      if (characters.at(-1) === " ") ends[ends.length - 1] = end;
      else { characters.push(" "); starts.push(index); ends.push(end); }
      continue;
    }
    const normalized = folded(segment.normalize("NFC"));
    for (let offset = 0; offset < normalized.length; offset += 1) {
      characters.push(normalized[offset]); starts.push(index); ends.push(end);
    }
  }
  const wanted = folded(needle);
  const index = characters.join("").indexOf(wanted);
  if (index < 0) return null;
  const restored = text.slice(starts[index], ends[index + wanted.length - 1]);
  // A normalized substring must not cut through a grapheme and silently restore
  // extra combining marks or joined characters outside the requested passage.
  return folded(canonicalText(restored)) === wanted ? restored : null;
}

function withoutTerminalPunctuation(text: string) {
  // A single sentence terminator can be omitted; ellipses and punctuation inside
  // a proposition are not rewritten. Returning original text keeps its meaning.
  return /[^.!?。！？][.!?。！？]$/u.test(text) ? text.slice(0, -1).trimEnd() : text;
}

/** Restore the literal submitted claim after benign whitespace, NFC and look-alike mark differences. */
export function restoreClaimQuote(quote: string, sourceText: string, whole = false): string | null {
  const requested = folded(canonicalText(quote));
  if (!requested) return null;
  if (whole) {
    const original = sourceText.trim();
    const canonical = folded(canonicalText(original));
    return canonical === requested || withoutTerminalPunctuation(canonical) === requested ||
      canonical === withoutTerminalPunctuation(requested)
      ? original : null;
  }
  const literal = quote.trim();
  if (sourceText.includes(literal)) return literal;
  return canonicalSpan(sourceText, requested);
}

/** Semicolon/newline-separated propositions can legitimately produce several claims. */
export function isShortClauseInput(original: string): boolean {
  return original.length <= 320 && !/[.!?。！？]\s+\S/u.test(original);
}

export function isSingleShortStatement(text: string): boolean {
  const original = text.trim();
  return isShortClauseInput(original) && !/[;；\r\n]/u.test(original);
}

/** Newly allowed short semicolon/newline claims must not silently omit words. */
export function claimsCoverShortText(quotes: readonly string[], sourceText: string): boolean {
  const original = sourceText.trim();
  return !isShortClauseInput(original) || claimsCoverText(quotes, original);
}

// A call to share, an urgency label, a link, an @name or an emoji says nothing that can be true or false.
// Only these exact words are forgiven when no claim quotes them. Any other word left outside the quoted
// claims still makes the coverage partial, so a forgiven word can never hide an unchecked statement.
const FILLER_PHRASES = [
  // Uzbek, Latin
  "shoshilinch xabar", "shoshilinch", "tezkor xabar", "tezkor", "diqqat", "muhim xabar", "muhim",
  "buni hammaga yuboring", "hammaga yuboring", "hammaga tarqating", "tezda tarqating", "tarqating",
  "do'stlaringizga ulashing", "ulashing", "kanalimizga obuna bo'ling", "kanalga obuna bo'ling", "obuna bo'ling",
  // Uzbek, Cyrillic
  "шошилинч хабар", "шошилинч", "тезкор хабар", "тезкор", "диққат", "муҳим хабар", "муҳим",
  "буни ҳаммага юборинг", "ҳаммага юборинг", "ҳаммага тарқатинг", "тезда тарқатинг", "тарқатинг",
  "дўстларингизга улашинг", "улашинг", "каналимизга обуна бўлинг", "каналга обуна бўлинг", "обуна бўлинг",
  // Russian
  "срочная новость", "срочно", "внимание", "важно", "молния", "перешлите всем", "отправьте всем", "расскажите всем",
  "поделитесь с друзьями", "поделитесь", "максимальный репост", "репост",
  "подписывайтесь на наш канал", "подписывайтесь на канал", "подписывайтесь",
  // English
  "breaking news", "breaking", "urgent", "attention", "important", "please share", "share this with everyone",
  "share with everyone", "share this", "share", "send this to everyone", "forward this to everyone",
  "subscribe to our channel", "subscribe", "follow us",
];
// A tag that names a place or a person can carry part of a claim, so only tags that name nothing are forgiven.
const FILLER_TAGS = ["tezkor", "shoshilinch", "muhim", "yangiliklar", "yangilik", "xabar", "тезкор", "шошилинч", "муҳим",
  "янгиликлар", "янгилик", "хабар", "новости", "новость", "срочно", "важно", "breaking", "news"];
const WORD_START = "(?<![\\p{L}\\p{N}_])";
const WORD_END = "(?![\\p{L}\\p{N}_])";
const phrasePattern = (phrase: string) => phrase
  .replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/'/gu, "['’‘ʻʼ`´]").replace(/ /gu, "\\s+");
// A link ends where its address ends. A blank that is no space (U+2800, U+3164, U+200B) glued a second
// sentence to a link, and that sentence was forgiven with it.
const LINK_TAIL = "(?:(?!\\p{Default_Ignorable_Code_Point})[\\p{L}\\p{N}\\-._~:/?#\\[\\]@!$&'()*+,;=%])+";
// Forgiven wherever they stand.
const FILLERS: readonly RegExp[] = [
  new RegExp(`(?:https?:\\/\\/|www\\.)${LINK_TAIL}`, "giu"),
  new RegExp(`(?<![\\p{L}\\p{N}_@.\\/])t\\.me\\/${LINK_TAIL}`, "giu"),
  // The name of an account is one word, or two joined by an underscore. More words than that read as a sentence.
  /(?<![\p{L}\p{N}_.@])@[a-z][a-z0-9]{2,30}(?:_[a-z0-9]{1,24})?(?![\p{L}\p{N}_])/giu,
  new RegExp(`#(?:${FILLER_TAGS.join("|")})${WORD_END}`, "giu"),
];
// A pictograph that says something about the claim is not decoration: plus, minus, a cross, a ban, a number,
// an arrow or a chart that points up or down, a thumb down.
const TELLING = "[\\u{2795}-\\u{2797}\\u{2716}\\u{274C}\\u{274E}\\u{26D4}\\u{1F6AB}\\u{1F6AD}\\u{1F6AF}\\u{1F6B1}\\u{1F6B3}\\u{1F6B7}" +
  "\\u{1F4F5}\\u{1F51E}\\u{1F51F}\\u{1F4AF}\\u{1F4C8}\\u{1F4C9}\\u{1F53A}-\\u{1F53D}\\u{2B06}\\u{2B07}\\u{2196}-\\u{2199}\\u{23EB}\\u{23EC}\\u{1F44E}]";
// A run starts with a pictograph. A joiner or a variation mark standing alone is not one.
const EMOJI = new RegExp(`(?:(?!${TELLING})\\p{Extended_Pictographic}[\\u{FE0F}\\u{200D}\\u{20E3}\\u{1F3FB}-\\u{1F3FF}]*)+`, "gu");
// A word such as "urgent" or "share" is a label only where it stands apart from the sentences. Inside one it
// is a word of the claim: "Share prices fell", "Срочно госпитализирован министр".
const FILLER_WORDS = new RegExp(`${WORD_START}(?:${[...FILLER_PHRASES].sort((a, b) => b.length - a.length).map(phrasePattern).join("|")})${WORD_END}`, "giu");
// Marks that only separate a forgiven word from the rest. A minus, a decimal point and an apostrophe are
// never among them: they touch what they change. So a dash separates only when it stands alone between
// spaces and no number follows, and a point, comma or star does not when a digit comes right after it.
const SEPARATOR = /[,:!?.…"«»“”„()[\]|•·*]/u;
const BEFORE_NUMBER = /[.,·*]/u;
const DASH = /[-‐‑‒–—―−]/u;
const SENTENCE_END = /[.!?。！？…]/u;
const GAP = /[\s;；]/u;
const LINE_BREAK = /[\n\r;；]/u;
const DIGIT = /\p{N}/u;

/** Check the submitted text independently of the provider's coverage estimate. */
export function claimsCoverText(quotes: readonly string[], sourceText: string): boolean {
  return claimReach(quotes, sourceText) !== "partial";
}

/**
 * How much of the text the quoted claims hold: all of it ("whole"), all but forgiven words such as a call
 * to share ("filler"), or less ("partial").
 */
export function claimReach(quotes: readonly string[], sourceText: string): "whole" | "filler" | "partial" {
  const original = sourceText.trim();
  const covered = new Uint8Array(original.length);
  for (const quote of quotes) {
    const span = restoreClaimQuote(quote, original);
    if (!span) return "partial";
    const start = original.indexOf(span);
    covered.fill(1, start, start + span.length);
  }
  let forgave = false;
  const size = original.length;
  const digitAt = (index: number) => index >= 0 && index < size && DIGIT.test(original[index]);
  // 1: forgiven. 2: a label word, forgiven only if it turns out to stand apart.
  const filler = new Uint8Array(size);
  for (const pattern of FILLERS) {
    for (const match of original.matchAll(pattern)) filler.fill(1, match.index, match.index + match[0].length);
  }
  for (const match of original.matchAll(EMOJI)) {
    // "➖5" and "5🔻" are read with the number.
    if (!digitAt(match.index - 1) && !digitAt(match.index + match[0].length)) filler.fill(1, match.index, match.index + match[0].length);
  }
  for (const match of original.matchAll(FILLER_WORDS)) {
    for (let index = match.index; index < match.index + match[0].length; index += 1) if (!filler[index]) filler[index] = 2;
  }
  // Every character is classed once and each neighbour question is answered in one pass, so a long run of
  // marks costs the same as any other text of its length.
  const gap = new Uint8Array(size);
  const stop = new Uint8Array(size);
  const edge = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) {
    const character = original[index];
    if (GAP.test(character)) gap[index] = 1;
    else if (SENTENCE_END.test(character)) stop[index] = 1;
    if (LINE_BREAK.test(character) || SEPARATOR.test(character) || SENTENCE_END.test(character) || DASH.test(character)) edge[index] = 1;
  }
  // A label word stands apart when on each side, past spaces, there is the edge of the text, a line break,
  // a mark, something forgiven, or another label word that stands apart on that side.
  const apart = new Uint8Array(size);
  for (const [from, step, bit] of [[0, 1, 1], [size - 1, -1, 2]] as const) {
    let open = true;
    for (let index = from; index >= 0 && index < size; index += step) {
      if (filler[index] === 2) {
        const before = index - step;
        if (before >= 0 && before < size && filler[before] === 2) open = (apart[before] & bit) !== 0;
        if (open) apart[index] |= bit;
      } else if (filler[index] === 1 || edge[index]) open = true;
      else if (!gap[index]) open = false;
    }
  }
  for (let index = 0; index < size; index += 1) if (filler[index] === 2) filler[index] = apart[index] === 3 ? 1 : 0;
  // Is the next thing after this place, past spaces, a digit?
  const numberNext = new Uint8Array(size + 1);
  for (let index = size - 1; index >= 0; index -= 1) numberNext[index] = gap[index] ? numberNext[index + 1] : digitAt(index) ? 1 : 0;
  // A mark that only separates: listed punctuation, or a dash that stands alone between spaces.
  const mark = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) {
    const character = original[index];
    if (DASH.test(character)) {
      if ((index === 0 || gap[index - 1]) && (index === size - 1 || gap[index + 1]) && !numberNext[index + 1]) mark[index] = 1;
    } else if (SEPARATOR.test(character) && !(BEFORE_NUMBER.test(character) && digitAt(index + 1))) mark[index] = 1;
  }
  // Is the first thing beside this place, past spaces and separating marks, a forgiven word? Bit 1: on the
  // left, bit 2: on the right.
  const beside = new Uint8Array(size);
  for (const [from, step, bit] of [[0, 1, 1], [size - 1, -1, 2]] as const) {
    let forgiven = false;
    for (let index = from; index >= 0 && index < size; index += step) {
      if (filler[index] && !covered[index]) forgiven = true;
      else if (covered[index] || !(gap[index] || mark[index])) forgiven = false;
      else if (forgiven) beside[index] |= bit;
    }
  }
  // "tugadi." and "tugadi!!!": marks that end a sentence, up to the next gap or the end of the text.
  const closes = new Uint8Array(size);
  for (let index = size - 1; index >= 0; index -= 1) {
    if (stop[index] && !covered[index] && (index === size - 1 || gap[index + 1] || closes[index + 1])) closes[index] = 1;
  }
  for (let index = 0; index < size; index += 1) {
    if (covered[index]) continue;
    if (filler[index]) { forgave = true; continue; }
    if (gap[index] || closes[index] || (mark[index] && beside[index])) continue;
    // Signs, decimal points and apostrophes are meaningful, not formatting gaps.
    return "partial";
  }
  return forgave ? "filler" : "whole";
}
