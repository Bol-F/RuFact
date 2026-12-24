import { anyOf, fillerWords } from "#src/modules/language/domain/rules/filler-words.ts";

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

// A call to share, an urgency label, a greeting, an ordinary hashtag, a link, an @name or an emoji says nothing that
// can be true or false. The words are lists of the language module (filler-words.ts), and the judge is told the same
// rule (FILLER_RULE). Any other word left outside the quoted claims still makes the coverage partial, so a forgiven
// word can never hide an unchecked statement.
const WORD_START = "(?<![\\p{L}\\p{N}_])";
const WORD_END = "(?![\\p{L}\\p{N}_])";
// A link ends where its address ends. A blank that is no space (U+2800, U+3164, U+200B) glued a second
// sentence to a link, and that sentence was forgiven with it.
const LINK_TAIL = "(?:(?!\\p{Default_Ignorable_Code_Point})[\\p{L}\\p{N}\\-._~:/?#\\[\\]@!$&'()*+,;=%])+";
// Forgiven wherever they stand.
const FILLERS: readonly RegExp[] = [
  new RegExp(`(?:https?:\\/\\/|www\\.)${LINK_TAIL}`, "giu"),
  new RegExp(`(?<![\\p{L}\\p{N}_@.\\/])t\\.me\\/${LINK_TAIL}`, "giu"),
  // The name of an account is one word, or two joined by an underscore. More words than that read as a sentence.
  /(?<![\p{L}\p{N}_.@])@[a-z][a-z0-9]{2,30}(?:_[a-z0-9]{1,24})?(?![\p{L}\p{N}_])/giu,
  new RegExp(`#(?:${anyOf(fillerWords("newsTags"))})${WORD_END}`, "giu"),
];
// A pictograph that says something about the claim is not decoration: plus, minus, a cross, a ban, a number,
// an arrow or a chart that points up or down, a thumb down.
const TELLING = "[\\u{2795}-\\u{2797}\\u{2716}\\u{274C}\\u{274E}\\u{26D4}\\u{1F6AB}\\u{1F6AD}\\u{1F6AF}\\u{1F6B1}\\u{1F6B3}\\u{1F6B7}" +
  "\\u{1F4F5}\\u{1F51E}\\u{1F51F}\\u{1F4AF}\\u{1F4C8}\\u{1F4C9}\\u{1F53A}-\\u{1F53D}\\u{2B06}\\u{2B07}\\u{2196}-\\u{2199}\\u{23EB}\\u{23EC}\\u{1F44E}]";
// A run starts with a pictograph. A joiner or a variation mark standing alone is not one.
const EMOJI = new RegExp(`(?:(?!${TELLING})\\p{Extended_Pictographic}[\\u{FE0F}\\u{200D}\\u{20E3}\\u{1F3FB}-\\u{1F3FF}]*)+`, "gu");
// A word such as "urgent" or "share" is a label only where it stands apart from the sentences. Inside one it
// is a word of the claim: "Share prices fell", "Срочно госпитализирован министр".
const LABELS = new RegExp(`${WORD_START}(?:${anyOf(fillerWords("labels"))})${WORD_END}`, "giu");
// The readers close the greeting: in "Hello, all flights are cancelled" the word "all" is one of the claim.
const READERS = `(?:${anyOf(fillerWords("readers"))})(?![^\\S\\r\\n]*[\\p{L}\\p{N}_])`;
const DEAR_READERS = `(?:${anyOf(fillerWords("honorifics"))})\\s+${READERS}`;
const GREETINGS = new RegExp(`${WORD_START}(?:(?:${anyOf(fillerWords("greetings"))})(?:,?\\s+(?:${DEAR_READERS}|${READERS}))?|${DEAR_READERS})${WORD_END}`, "giu");
// The whole tag, with what is glued to it by an apostrophe or a hyphen. Behind a dash, a colon or a word such as "on"
// it is the end of the sentence: "The biggest problem is #economy".
const HASHTAG = new RegExp(`#(?<!(?:${WORD_START}(?:${anyOf(fillerWords("linking"))})\\s+|[:‐‑‒–—―−-]\\s*)#)([\\p{L}\\p{N}_]+(?:['’‘ʻʼ\`´-][\\p{L}\\p{N}_]+)*)`, "giu");
const TOPIC_TAGS = new Set(fillerWords("topicTags"));
const ENDINGS = anyOf(fillerWords("endings"));
const INFLECTED = new RegExp(`^(?:${ENDINGS}){0,3}$`, "u");
const LAST_ENDING = new RegExp(`(?:${ENDINGS})$`, "u");
const PLACES = new Set(fillerWords("places"));
const LINKING = new Set(fillerWords("linking"));
// An apostrophe is a part of the word only between letters: 'fake' in quotation marks is still that word.
const DENIAL = new RegExp(`(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}]')(?:${fillerWords("denials").map(denial => denial.source).join("|")})(?![\\p{L}\\p{N}]|'[\\p{L}\\p{N}])`, "u");
const TAG_MARK = /^[^\p{L}\p{N}_]?#\p{L}$/u;
const NAME = /^\p{Lu}[\p{Ll}']+$/u;
/** Inside a sentence, where only a name has a capital letter. */
const INSIDE = /[\p{L}\p{N}',-]\s+$/u;

/**
 * Does a tag say nothing that the claims do not say? It names a topic, or it repeats a name of theirs ("#Toshkent",
 * "#AmirTemur"). An ordinary word is not forgiven even when the claims hold it: "was not arrested #arrested", or
 * "prices fell, wages rose #prices #rose". When a claim denies something, no name of its own is forgiven either: a word
 * with a capital letter may be the denied one, as in "Prices Rose, ministry denies". A listed place always is.
 */
function ordinaryTag(claims: readonly string[]): (tag: string) => boolean {
  const words: string[] = [], names: string[] = [];
  for (const claim of claims.map(quote => folded(canonicalText(quote)))) {
    const found = [...claim.matchAll(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu)];
    words.push(...found.map(([word]) => word.toLowerCase()));
    // In a headline such as "Claim That Prices Rose Is False, experts say" a capital letter shows no name. One word
    // like "That" with a capital gives it away, and so do capitals on most words after the first.
    const later = found.slice(1).filter(([word]) => /^\p{L}/u.test(word));
    const capitals = later.filter(([word]) => /^\p{Lu}/u.test(word));
    if (DENIAL.test(claim.toLowerCase()) || capitals.length * 2 > later.length || capitals.some(([word]) => LINKING.has(word.toLowerCase()))) continue;
    const named = found.map(({ 0: word, index }) => NAME.test(word) && INSIDE.test(claim.slice(Math.max(0, index - 8), index)));
    found.forEach(([word], at) => {
      if (named[at]) names.push(word.toLowerCase());
      // "Amir Temur": the first of two or three words may open the sentence.
      if (!NAME.test(word)) return;
      let name = word;
      for (let next = at + 1; next < at + 3 && named[next]; next += 1) names.push((name += found[next][0]).toLowerCase());
    });
  }
  const inflected = (list: readonly string[], stem: string, shortest: number) =>
    stem.length >= shortest && list.some(word => word.startsWith(stem) && INFLECTED.test(word.slice(stem.length)));
  // "Москва" and "в Москве" differ in the last letter of both.
  const repeats = (list: readonly string[], tag: string) =>
    list.includes(tag) || inflected(list, tag, 3) || inflected(list, tag.replace(LAST_ENDING, ""), 4);
  const known = new Map<string, boolean>();
  return tag => {
    const plain = folded(tag.normalize("NFC")).toLowerCase().replace(/[_-]/gu, "");
    let ordinary = known.get(plain);
    if (ordinary === undefined) {
      ordinary = !DIGIT.test(plain) && (TOPIC_TAGS.has(plain) || repeats(names, plain) || (PLACES.has(plain) && repeats(words, plain)));
      known.set(plain, ordinary);
    }
    return ordinary;
  };
}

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
// What stands at a character of the text: something forgiven, or a word that is forgiven only if it turns out to
// stand apart. Each kind of word has a bit, because a mark can part one kind from a sentence and not another.
const FORGIVEN = 1, LABEL = 2, GREETING = 4, TAG = 8;
const EVERY_KIND = LABEL | GREETING | TAG;
/**
 * The kinds of word that this mark parts from what follows them or, with `before`, from what goes before them. A
 * greeting in quotation marks is a name, and before a dash it is the subject: "Салом — бу сўз".
 */
function partedBy(mark: string, before: boolean): number {
  if (LINE_BREAK.test(mark) || SENTENCE_END.test(mark) || mark === "|" || mark === "•") return EVERY_KIND;
  if (mark === "," && !before) return LABEL | GREETING;
  if (mark === ":" || mark === ")" || mark === "]") return LABEL | TAG;
  return SEPARATOR.test(mark) || DASH.test(mark) ? LABEL : 0;
}

/** Check the submitted text independently of the provider's coverage estimate. */
export function claimsCoverText(quotes: readonly string[], sourceText: string): boolean {
  return claimReach(quotes, sourceText) !== "partial";
}

/**
 * How much of the text the quoted claims hold: all of it ("whole"), all but forgiven words such as a greeting or a
 * call to share ("filler"), or less ("partial").
 */
export function claimReach(quotes: readonly string[], sourceText: string): "whole" | "filler" | "partial" {
  const original = sourceText.trim();
  const covered = new Uint8Array(original.length);
  const spans: string[] = [];
  for (const quote of quotes) {
    const span = restoreClaimQuote(quote, original);
    if (!span) return "partial";
    spans.push(span);
    const start = original.indexOf(span);
    covered.fill(1, start, start + span.length);
  }
  let forgave = false;
  const size = original.length;
  const digitAt = (index: number) => index >= 0 && index < size && DIGIT.test(original[index]);
  const filler = new Uint8Array(size);
  for (const pattern of FILLERS) {
    for (const match of original.matchAll(pattern)) filler.fill(FORGIVEN, match.index, match.index + match[0].length);
  }
  for (const match of original.matchAll(EMOJI)) {
    // "➖5" and "5🔻" are read with the number.
    if (!digitAt(match.index - 1) && !digitAt(match.index + match[0].length)) filler.fill(FORGIVEN, match.index, match.index + match[0].length);
  }
  const ordinary = ordinaryTag(spans);
  for (const [pattern, kind] of [[LABELS, LABEL], [GREETINGS, GREETING], [HASHTAG, TAG]] as const) {
    for (const match of original.matchAll(pattern)) {
      if (kind === TAG && !ordinary(match[1])) continue;
      for (let index = match.index; index < match.index + match[0].length; index += 1) if (!filler[index]) filler[index] = kind;
    }
  }
  // Every character is classed once and each neighbour question is answered in one pass, so a long run of
  // marks costs the same as any other text of its length.
  const gap = new Uint8Array(size);
  const stop = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) {
    if (GAP.test(original[index])) gap[index] = 1;
    else if (SENTENCE_END.test(original[index])) stop[index] = 1;
  }
  // A word stands apart when on each side, past spaces, there is the edge of the text, a mark that parts it from
  // the rest, something forgiven, or another word that stands apart on that side. A tag may follow a sentence
  // without a mark, so any text before it will do.
  const apart = new Uint8Array(size);
  for (const [from, step, bit, anyText] of [[0, 1, 1, TAG], [size - 1, -1, 2, 0]] as const) {
    let open = EVERY_KIND;
    for (let index = from; index >= 0 && index < size; index += step) {
      const kind = filler[index];
      if (kind > FORGIVEN && !(open & kind)) open = anyText;
      else if (kind) {
        if (kind > FORGIVEN) apart[index] |= bit;
        open = EVERY_KIND;
      } else {
        const parted = partedBy(original[index], step === 1);
        if (parted) open |= parted;
        else if (!gap[index]) open = anyText;
      }
    }
  }
  for (let index = 0; index < size; index += 1) if (filler[index] > FORGIVEN) filler[index] = apart[index] === 3 ? FORGIVEN : 0;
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
    // "#Toshkent metrosi", quoted without the mark of its tag.
    if (original[index] === "#" && covered[index + 1] && TAG_MARK.test(original.slice(Math.max(0, index - 1), index + 2))) { forgave = true; continue; }
    // Signs, decimal points and apostrophes are meaningful, not formatting gaps.
    return "partial";
  }
  return forgave ? "filler" : "whole";
}
