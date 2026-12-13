// Step 1 of the v5 pipeline (ALGORITHM.md §6.1 item 1): remove invisible characters, normalise to NFC,
// collapse whitespace inside lines, and keep a UTF-16 map from the prepared text back to the original.
//
// - Removed and counted in hiddenChars: U+200B, U+200C, U+200D (ZWJ survives only between emoji),
//   U+2060, U+FEFF, U+00AD, bidi controls U+202A–U+202E, U+2066–U+2069, U+200E, U+200F, and every
//   C0/C1 control character except \n and \t.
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
const HIDDEN_CODE_POINTS = new Set([
  0x200b, 0x200c, 0x2060, 0xfeff, 0x00ad, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068,
  0x2069, 0x200e, 0x200f,
]);
const CONTROL = /\p{Cc}/u;
const MARK = /\p{M}/u;
const EXTENDED_PICTOGRAPHIC = new RegExp(String.raw`\p{Extended_Pictographic}`, "u");
const EMOJI_MODIFIER = new RegExp(String.raw`\p{Emoji_Modifier}`, "u");
const VARIATION_SELECTOR_16 = "\u{FE0F}";
const HORIZONTAL_SPACE = /[^\S\n]/u;

/** True for a code point that step 1 removes and counts (ZWJ handled separately: it depends on neighbours). */
export function isHiddenCodePoint(codePoint: number): boolean {
  if (codePoint === 0x0a || codePoint === 0x09 || codePoint === 0x0d) return false;
  return HIDDEN_CODE_POINTS.has(codePoint) || CONTROL.test(String.fromCodePoint(codePoint));
}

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
    if (codePoint === ZWJ) {
      const nextCodePoint = original.codePointAt(i + 1);
      const next = nextCodePoint === undefined ? undefined : String.fromCodePoint(nextCodePoint);
      const keep = isEmojiTail(chars[chars.length - 1]) && next !== undefined && EXTENDED_PICTOGRAPHIC.test(next);
      if (!keep) {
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
      pushUnits(out, " ", pendingStart, pendingEnd);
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
