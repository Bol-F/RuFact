import "./helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { isHiddenCodePoint, originalSubstring, prepareText, toOriginalSpan } from "../../lib/verify/text-prep.ts";

// Escapes use the \u{...} form throughout so that no invisible character sits in this file.
const HIDDEN = [
  0x200b, 0x200c, 0x2060, 0xfeff, 0x00ad, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069,
  0x200e, 0x200f,
];
const ZWJ = "\u{200D}";

test("every invisible and bidi character is removed and counted", () => {
  for (const codePoint of HIDDEN) {
    const char = String.fromCodePoint(codePoint);
    const prepared = prepareText(`Nar${char}x oshdi`);
    assert.equal(prepared.text, "Narx oshdi", `U+${codePoint.toString(16)}`);
    assert.equal(prepared.hiddenChars, 1, `U+${codePoint.toString(16)}`);
    assert.equal(originalSubstring(prepared, 0, 4), `Nar${char}x`);
  }
  const all = HIDDEN.map((codePoint) => String.fromCodePoint(codePoint)).join("");
  const prepared = prepareText(`${all}Dollar${all} 12 172${all}`);
  assert.equal(prepared.text, "Dollar 12 172");
  assert.equal(prepared.hiddenChars, HIDDEN.length * 3);
});

test("C0 and C1 controls except \\n and \\t are removed and counted", () => {
  for (let codePoint = 0; codePoint <= 0x9f; codePoint += 1) {
    if (codePoint >= 0x20 && codePoint < 0x7f) continue;
    const expected = ![0x09, 0x0a, 0x0d].includes(codePoint);
    assert.equal(isHiddenCodePoint(codePoint), expected, `U+${codePoint.toString(16)}`);
  }
  const prepared = prepareText("a\u{0}b\u{7}c\u{1B}d\u{7F}e\u{85}f\u{9F}g");
  assert.equal(prepared.text, "abcdefg");
  assert.equal(prepared.hiddenChars, 6);
  assert.equal(prepareText("a\tb").text, "a b");
});

test("ZWJ stays only inside an emoji sequence", () => {
  const family = `👨${ZWJ}👩${ZWJ}👧`;
  const kept = prepareText(`Oila ${family} keldi`);
  assert.equal(kept.text, `Oila ${family} keldi`);
  assert.equal(kept.hiddenChars, 0);
  const tone = prepareText(`👍🏽${ZWJ}🔥`);
  assert.equal(tone.text, `👍🏽${ZWJ}🔥`);
  const removed = prepareText(`Nar${ZWJ}x ${ZWJ}👍 👍${ZWJ}!`);
  assert.equal(removed.text, "Narx 👍 👍!");
  assert.equal(removed.hiddenChars, 3);
});

test("NFC, whitespace collapse and line breaks", () => {
  const decomposed = prepareText("Cafe\u{301}  bor");
  assert.equal(decomposed.text, "Caf\u{E9} bor");
  assert.equal(originalSubstring(decomposed, 3, 4), "e\u{301}");
  assert.equal(originalSubstring(decomposed, 4, 5), "  ");
  const lines = prepareText("  Birinchi \t qator  \r\n\r\n  Ikkinchi\u{A0}\u{A0}qator\rUchinchi\u{2028}Toʻrtinchi  ");
  assert.equal(lines.text, "Birinchi qator\n\nIkkinchi qator\nUchinchi\nToʻrtinchi");
  assert.equal(lines.hiddenChars, 0);
  const crlf = lines.text.indexOf("\n");
  assert.equal(originalSubstring(lines, crlf, crlf + 1), "\r\n");
  assert.deepEqual(toOriginalSpan(lines, 0, 0), [2, 2]);
  assert.deepEqual(toOriginalSpan(lines, lines.text.length, lines.text.length), [lines.original.length, lines.original.length]);
  assert.throws(() => toOriginalSpan(lines, 3, 2), RangeError);
  assert.throws(() => toOriginalSpan(lines, 0, lines.text.length + 1), RangeError);
  assert.equal(prepareText("").text, "");
  assert.equal(prepareText("\u{200B}\u{200B}").hiddenChars, 2);
});

test("Uzbek apostrophes and Cyrillic survive untouched", () => {
  const input = "Oʻzbekiston Respublikasi Markaziy banki; Ўзбекистон ва gʻalla, maʼlumot";
  const prepared = prepareText(input);
  assert.equal(prepared.text, input);
  assert.equal(prepared.hiddenChars, 0);
});

// ------------------------------------------------------------------ property: 500 seeded strings

function mulberry32(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = [
  "a", "b", "z", "O", "ʻ", "ʼ", "'", "’", "o", "g", "Ў", "қ", "ғ", "ҳ", "ш", "Ж", "1", "0", ".", ",", "!", "?", ";",
  "«", "»", "—", " ", " ", "  ", "\t", "\u{A0}", "\u{3000}", "\n", "\r\n", "\r", "\u{2028}", "\u{2029}",
  "\u{200B}", "\u{200C}", ZWJ, ZWJ, "\u{2060}", "\u{FEFF}", "\u{AD}", "\u{202A}", "\u{202E}", "\u{2066}", "\u{2069}",
  "\u{200E}", "\u{200F}", "\u{0}", "\u{7}", "\u{1B}", "\u{7F}", "\u{85}", "\u{9F}",
  "👍", "🔥", "👨", "👩", "🏽", "\u{FE0F}", "e\u{301}", "o\u{308}", "\u{301}", "\u{302}", "\u{316}", "\u{307}",
  "q\u{301}\u{316}", "\u{1100}", "\u{1161}", "\u{11A8}", "\u{AC00}", "\u{1D518}", "😀",
];

function randomText(random) {
  const length = Math.floor(random() * 40);
  let out = "";
  for (let i = 0; i < length; i += 1) out += PIECES[Math.floor(random() * PIECES.length)];
  return out;
}

const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
const EMOJI_TAIL = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\u{FE0F}/u;

function expectedHiddenCount(original) {
  // Independent count: every listed code point and every control except \t \n \r, plus each ZWJ that is
  // not between an emoji (or a modifier or VS16) and a pictographic character.
  const chars = [...original];
  let count = 0;
  let previousKept;
  for (let i = 0; i < chars.length; i += 1) {
    const c = chars[i];
    const cp = c.codePointAt(0);
    if (c === ZWJ) {
      const next = chars[i + 1];
      const keep = previousKept !== undefined && EMOJI_TAIL.test(previousKept) && next !== undefined && PICTOGRAPHIC.test(next);
      if (!keep) {
        count += 1;
        continue;
      }
    } else if (HIDDEN.includes(cp) || (/\p{Cc}/u.test(c) && !["\t", "\n", "\r"].includes(c))) {
      count += 1;
      continue;
    }
    previousKept = c;
  }
  return count;
}

test("property: on 500 seeded strings the offset map returns the original substrings", () => {
  const random = mulberry32(0x5eed2026);
  let spansChecked = 0;
  for (let n = 0; n < 500; n += 1) {
    const original = randomText(random);
    const prepared = prepareText(original);
    const { text, starts, ends } = prepared;
    const label = JSON.stringify(original);

    // Shape of the prepared text.
    assert.equal(starts.length, text.length, label);
    assert.equal(ends.length, text.length, label);
    assert.equal(text, text.normalize("NFC"), label);
    for (const char of text) {
      const cp = char.codePointAt(0);
      assert.ok(!HIDDEN.includes(cp), `${label}: hidden U+${cp.toString(16)} left`);
      assert.ok(char === "\n" || !/\p{Cc}/u.test(char), `${label}: control U+${cp.toString(16)} left`);
      assert.ok(!/[\u{2028}\u{2029}]/u.test(char), `${label}: line separator left`);
    }
    assert.ok(!/ {2}| \n|\n | $|^ /u.test(text), `${label}: whitespace not collapsed: ${JSON.stringify(text)}`);
    assert.ok(!/[^\S \n]/u.test(text), `${label}: whitespace other than space and \\n: ${JSON.stringify(text)}`);
    assert.equal(prepared.hiddenChars, expectedHiddenCount(original), label);

    // Every prepared unit maps to a non-empty original range; ranges never go backwards.
    for (let i = 0; i < text.length; i += 1) {
      assert.ok(starts[i] >= 0 && starts[i] < ends[i] && ends[i] <= original.length, `${label} @${i}`);
      if (i > 0) {
        const sameAtom = starts[i] === starts[i - 1] && ends[i] === ends[i - 1];
        assert.ok(sameAtom || ends[i - 1] <= starts[i], `${label} @${i}: ranges overlap`);
      }
    }

    // Round trip: a span on atom boundaries, without whitespace or ZWJ at its edges, is exactly what
    // step 1 makes of the original substring the map points to.
    const boundaries = [0];
    for (let i = 1; i < text.length; i += 1) {
      if (starts[i] !== starts[i - 1] || ends[i] !== ends[i - 1]) boundaries.push(i);
    }
    boundaries.push(text.length);
    const edgeOk = (i) => !/\s/u.test(text[i]) && text[i] !== ZWJ;
    for (let attempt = 0; attempt < 6 && boundaries.length > 1; attempt += 1) {
      const a = boundaries[Math.floor(random() * (boundaries.length - 1))];
      const later = boundaries.filter((b) => b > a);
      const b = later[Math.floor(random() * later.length)];
      if (!edgeOk(a) || !edgeOk(b - 1)) continue;
      const slice = originalSubstring(prepared, a, b);
      const [from, to] = toOriginalSpan(prepared, a, b);
      assert.equal(slice, original.slice(from, to));
      assert.equal(prepareText(slice).text, text.slice(a, b), `${label} [${a}, ${b})`);
      spansChecked += 1;
    }
  }
  assert.ok(spansChecked > 1_000, `only ${spansChecked} spans checked`);
});
