// Step 1 of the v5 pipeline (ALGORITHM.md §6.1 item 1): remove invisible characters, normalise to NFC,
// collapse whitespace inside lines, and keep a UTF-16 map from the prepared text back to the original.
//
// - Removed and counted in hiddenChars:
//   - every Default_Ignorable_Code_Point except U+200D and U+FE0F (their rules follow). That covers U+200B,
//     U+200C, U+2060, U+FEFF, U+00AD, the bidi controls U+202A–U+202E, U+2066–U+2069, U+200E, U+200F and
//     U+061C, the invisible operators U+2061–U+2064, U+180E, the tag characters U+E0000–U+E007F (they spell
//     hidden ASCII, "ASCII smuggling"; a subdivision flag loses its tags and shows as a plain black flag), the
//     variation selectors other than U+FE0F and the Hangul fillers;
//   - every other format character (General_Category Cf) except the prepended concatenation marks (U+0600–U+0605,
//     U+06DD, U+070F, U+0890, U+0891, U+08E2, U+110BD, U+110CD), which are visible. Unicode leaves the
//     interlinear annotation controls U+FFF9–U+FFFB and the Egyptian hieroglyph format controls U+13430–U+1343F
//     out of Default_Ignorable, yet renderers that do not support them show nothing;
//   - every C0/C1 control character except \n and \t;
//   - every unpaired surrogate (malformed UTF-16, which JSON.parse keeps from \u escapes). Kept, a lone high and a
//     lone low surrogate on both sides of a removed character would fuse into a new code point that was never
//     checked: U+DB40 U+200B U+DC49 would become the tag character U+E0049;
//   - U+FE0F (VS16) unless the character kept before it is Extended_Pictographic (❤️, 👍️), or a keycap base
//     0–9, # or * with U+20E3 right after the VS16 (1️⃣). Anywhere else it is invisible and would split a word
//     or a number for the key tiers and the extractors ("yol" VS16 "gʻon", "12" VS16 "000");
//   - U+200D (ZWJ) unless the character kept before it is an emoji (pictographic, an emoji modifier or a kept
//     VS16) and the next character is pictographic.
//   So prepared.text is well-formed UTF-16, and no Default_Ignorable code point survives other than those ZWJ
//   and VS16.
// - Line breaks are kept: \r\n, a lone \r, U+2028 and U+2029 become \n (they are line ends, not hidden).
// - Runs of horizontal whitespace become one U+0020; whitespace at the start and end of a line is dropped.
// - starts[i] and ends[i] give the original UTF-16 range of prepared unit i, so every quote shown to the
//   user can be cut from the text the user actually sent.
//
// Pure module: no I/O, no environment, no Intl.Segmenter.

export interface PreparedText {
  readonly original: string;
  readonly text: string;
  readonly starts: readonly number[];
  readonly ends: readonly number[];
  readonly hiddenChars: number;
}

const ZWJ = 0x200d;
const VS16 = 0xfe0f;
const COMBINING_ENCLOSING_KEYCAP = 0x20e3;
// Default_Ignorable_Code_Point (no visible rendering of its own), controls (Cc) and format characters (Cf), as
// ECMAScript properties. Of the format characters only the prepended concatenation marks below are drawn.
const HIDDEN_PROPERTY = new RegExp(String.raw`[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}]`, "u");
// Prepended_Concatenation_Mark (not an ECMAScript property): format characters that are drawn, as signs spanning
// the digits after them.
const PREPENDED_CONCATENATION_MARKS: readonly (readonly [number, number])[] = [
  [0x0600, 0x0605],
  [0x06dd, 0x06dd],
  [0x070f, 0x070f],
  [0x0890, 0x0891],
  [0x08e2, 0x08e2],
  [0x110bd, 0x110bd],
  [0x110cd, 0x110cd],
];
const MARK = /\p{M}/u;
const EXTENDED_PICTOGRAPHIC = new RegExp(String.raw`\p{Extended_Pictographic}`, "u");
const EMOJI_MODIFIER = new RegExp(String.raw`\p{Emoji_Modifier}`, "u");
const KEYCAP_BASE = /^[0-9#*]$/u;
const VARIATION_SELECTOR_16 = "\u{FE0F}";
const HORIZONTAL_SPACE = /[^\S\n]/u;

function isPrependedConcatenationMark(codePoint: number) {
  return PREPENDED_CONCATENATION_MARKS.some(([from, to]) => from <= codePoint && codePoint <= to);
}

/**
 * True for a code point that step 1 removes and counts wherever it stands. ZWJ and VS16 have rules that depend on
 * their neighbours (prepareText). A surrogate reaches this function only unpaired: prepareText reads a valid pair
 * as one code point.
 */
export function isHiddenCodePoint(codePoint: number): boolean {
  if (codePoint === 0x0a || codePoint === 0x09 || codePoint === 0x0d) return false;
  if (codePoint === ZWJ || codePoint === VS16) return false;
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return true;
  return HIDDEN_PROPERTY.test(String.fromCodePoint(codePoint)) && !isPrependedConcatenationMark(codePoint);
}

/** VS16 selects the emoji style of a pictographic character or of a keycap (1 VS16 U+20E3); elsewhere it hides. */
function keepsVariationSelector16(previous: string | undefined, nextCodePoint: number | undefined) {
  if (previous === undefined) return false;
  if (EXTENDED_PICTOGRAPHIC.test(previous)) return true;
  return KEYCAP_BASE.test(previous) && nextCodePoint === COMBINING_ENCLOSING_KEYCAP;
}

// A kept VS16 always follows a pictographic character here: a keycap VS16 is followed by U+20E3, never by a ZWJ.
function isEmojiTail(char: string | undefined) {
  return (
    char !== undefined &&
    (EXTENDED_PICTOGRAPHIC.test(char) || EMOJI_MODIFIER.test(char) || char === VARIATION_SELECTOR_16)
  );
}

// Hangul medial vowels and final consonants compose with the preceding syllable under NFC.
function joinsPrevious(char: string) {
  if (MARK.test(char)) return true;
  const cp = char.codePointAt(0) ?? 0;
  return (cp >= 0x1160 && cp <= 0x11ff) || (cp >= 0xd7b0 && cp <= 0xd7ff);
}

interface Units {
  text: string;
  starts: number[];
  ends: number[];
}

function pushUnits(out: Units, piece: string, start: number, end: number) {
  out.text += piece;
  for (let k = 0; k < piece.length; k += 1) {
    out.starts.push(start);
    out.ends.push(end);
  }
}

/** NFC per cluster (base + following marks), each cluster mapped to its original range. */
function normalizeClusters(chars: readonly string[], starts: readonly number[], ends: readonly number[]): Units {
  const out: Units = { text: "", starts: [], ends: [] };
  let i = 0;
  while (i < chars.length) {
    let j = i + 1;
    while (j < chars.length && joinsPrevious(chars[j])) j += 1;
    const cluster = chars.slice(i, j).join("");
    const normalized = cluster.normalize("NFC");
    if (normalized === cluster) {
      for (let k = i; k < j; k += 1) pushUnits(out, chars[k], starts[k], ends[k]);
    } else if (j - i > 1 && normalized.startsWith(chars[i])) {
      // The base stayed as it was and only its marks were reordered: the base keeps its own range (a space
      // before reordered marks must stay a separate unit for the whitespace collapse).
      pushUnits(out, chars[i], starts[i], ends[i]);
      pushUnits(out, normalized.slice(chars[i].length), starts[i + 1], ends[j - 1]);
    } else {
      pushUnits(out, normalized, starts[i], ends[j - 1]);
    }
    i = j;
  }
  const whole = chars.join("").normalize("NFC");
  if (out.text === whole) return out;
  // Composition crossed a cluster boundary (rare scripts): map the differing middle to its whole range.
  let prefix = 0;
  while (prefix < out.text.length && prefix < whole.length && out.text[prefix] === whole[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < out.text.length - prefix &&
    suffix < whole.length - prefix &&
    out.text[out.text.length - 1 - suffix] === whole[whole.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const middleStart = out.starts[prefix] ?? out.starts[out.starts.length - 1] ?? 0;
  const middleEnd = out.ends[out.text.length - suffix - 1] ?? middleStart;
  const fixed: Units = { text: "", starts: [], ends: [] };
  for (let k = 0; k < prefix; k += 1) pushUnits(fixed, out.text[k], out.starts[k], out.ends[k]);
  pushUnits(fixed, whole.slice(prefix, whole.length - suffix), middleStart, middleEnd);
  for (let k = out.text.length - suffix; k < out.text.length; k += 1) {
    pushUnits(fixed, out.text[k], out.starts[k], out.ends[k]);
  }
  return fixed;
}

/** Runs step 1 on the text the user sent. */
export function prepareText(original: string): PreparedText {
  const chars: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let hiddenChars = 0;
  let i = 0;
  while (i < original.length) {
    const codePoint = original.codePointAt(i) ?? 0;
    const char = String.fromCodePoint(codePoint);
    const width = char.length;
    if (codePoint === 0x0d) {
      const crlf = original.charCodeAt(i + 1) === 0x0a;
      chars.push("\n");
      starts.push(i);
      ends.push(i + (crlf ? 2 : 1));
      i += crlf ? 2 : 1;
      continue;
    }
    if (codePoint === 0x2028 || codePoint === 0x2029) {
      chars.push("\n");
      starts.push(i);
      ends.push(i + 1);
      i += 1;
      continue;
    }
    // ZWJ and VS16 look at the character kept before them, so a VS16 dropped after a letter also drops the ZWJ
    // after it (a + VS16 + ZWJ + 👍 gives a👍).
    if (codePoint === ZWJ) {
      const nextCodePoint = original.codePointAt(i + 1);
      const next = nextCodePoint === undefined ? undefined : String.fromCodePoint(nextCodePoint);
      const keep = isEmojiTail(chars[chars.length - 1]) && next !== undefined && EXTENDED_PICTOGRAPHIC.test(next);
      if (!keep) {
        hiddenChars += 1;
        i += width;
        continue;
      }
    } else if (codePoint === VS16) {
      if (!keepsVariationSelector16(chars[chars.length - 1], original.codePointAt(i + 1))) {
        hiddenChars += 1;
        i += width;
        continue;
      }
    } else if (isHiddenCodePoint(codePoint)) {
      hiddenChars += 1;
      i += width;
      continue;
    }
    chars.push(char);
    starts.push(i);
    ends.push(i + width);
    i += width;
  }

  const nfc = normalizeClusters(chars, starts, ends);
  const out: Units = { text: "", starts: [], ends: [] };
  let pendingStart = -1;
  let pendingEnd = -1;
  for (let k = 0; k < nfc.text.length; k += 1) {
    const unit = nfc.text[k];
    if (unit === "\n") {
      pendingStart = -1;
      pushUnits(out, "\n", nfc.starts[k], nfc.ends[k]);
      continue;
    }
    if (HORIZONTAL_SPACE.test(unit)) {
      if (pendingStart < 0) pendingStart = nfc.starts[k];
      pendingEnd = nfc.ends[k];
      continue;
    }
    if (pendingStart >= 0 && out.text.length > 0 && !out.text.endsWith("\n")) {
      // Never into the next unit's range: a space that NFC merged with following marks (U+2000 + U+0301)
      // shares that range, and then the space joins that unit's atom instead of overlapping it.
      const end = Math.min(pendingEnd, nfc.starts[k]);
      if (end > pendingStart) pushUnits(out, " ", pendingStart, end);
      else pushUnits(out, " ", nfc.starts[k], nfc.ends[k]);
    }
    pendingStart = -1;
    pushUnits(out, unit, nfc.starts[k], nfc.ends[k]);
  }
  return Object.freeze({ original, text: out.text, starts: out.starts, ends: out.ends, hiddenChars });
}

/** Original UTF-16 range of the prepared range [start, end). */
export function toOriginalSpan(prepared: PreparedText, start: number, end: number): [number, number] {
  if (start < 0 || end > prepared.text.length || start > end) {
    throw new RangeError("Prepared span is out of range.");
  }
  if (start === end) {
    const at = start < prepared.starts.length ? prepared.starts[start] : prepared.original.length;
    return [at, at];
  }
  return [prepared.starts[start], prepared.ends[end - 1]];
}

/** The original text behind the prepared range [start, end): what results quote back to the user. */
export function originalSubstring(prepared: PreparedText, start: number, end: number): string {
  const [from, to] = toOriginalSpan(prepared, start, end);
  return prepared.original.slice(from, to);
}
