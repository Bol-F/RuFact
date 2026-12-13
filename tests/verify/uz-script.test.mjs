import "./helpers/no-network.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  cyrillicToLatin1995,
  findAtTier,
  foldConfusables,
  keyboardKey,
  keyedWords,
  latin1995ToLatin2026,
  latin2026ToLatin1995,
  latinOrthography,
  literalPattern,
  looseKey,
  matchesAlias,
  matchTiered,
  normalizeApostrophes,
  stemCandidates,
  strictKey,
  tierPattern,
  tierTexts,
} from "../../lib/verify/uz-script.ts";

const vectors = JSON.parse(readFileSync(new URL("../../lib/verify/uz-script.vectors.json", import.meta.url), "utf8"));

// ------------------------------------------------------------------ R3 checks (r3-prototype/uz-nlp.test.mjs)
// The shared vectors are the Python parity set (312 checks). Dates, numbers and negation of the R3 file are
// ported with the extractors (V-EXTRACTORS); everything about script, keys and alias stems is here.

test("R3 shared vectors: Cyrillic -> Latin 1995 -> Latin 2026 -> key, and 2026 -> 1995", () => {
  let checks = 0;
  for (const v of vectors.transliteration) {
    assert.equal(cyrillicToLatin1995(v.cyr), v.lat1995, v.cyr);
    assert.equal(latin1995ToLatin2026(v.lat1995), v.lat2026, v.lat1995);
    assert.equal(latin2026ToLatin1995(v.lat2026), v.lat1995, v.lat2026);
    for (const input of [v.cyr, v.lat1995]) assert.equal(strictKey(input), v.key, input);
    assert.equal(strictKey(v.lat2026, "uz", "2026"), v.key, v.lat2026);
    checks += 6;
  }
  assert.equal(checks, 240);
});

test("R3 shared vectors: apostrophe normalisation", () => {
  for (const v of vectors.apostrophes) assert.equal(normalizeApostrophes(v.in), v.out, v.in);
  assert.equal(vectors.apostrophes.length, 15);
});

test("R3 shared vectors: one strict key per word across scripts, orthographies and look-alikes", () => {
  let checks = 0;
  for (const group of vectors.sameKey) {
    for (const input of group.inputs) {
      assert.equal(strictKey(input), group.key, input);
      checks += 1;
    }
  }
  for (const v of vectors.orthographyHint) {
    assert.equal(strictKey(v.in, "uz", v.orthography), v.key);
    checks += 1;
  }
  assert.equal(checks, 39);
});

test("R3 shared vectors: loose and keyboard keys", () => {
  let checks = 0;
  for (const g of vectors.looseKey) {
    for (const input of g.inputs) {
      assert.equal(looseKey(strictKey(input)), g.key, input);
      checks += 1;
    }
  }
  for (const g of vectors.keyboardKey) {
    for (const input of g.inputs) {
      assert.equal(keyboardKey(strictKey(input)), g.key, input);
      checks += 1;
    }
  }
  assert.equal(checks, 18);
});

test("R3 orthography detection", () => {
  assert.equal(latinOrthography("Özbekiston poytaxti Toşkent"), "2026");
  assert.equal(latinOrthography("O'zbekiston poytaxti Toshkent"), "1995");
  assert.equal(latinOrthography("Toshkent"), "unknown");
  assert.equal(strictKey("Ishoq Özbekistonda yaşaydi"), "ishoq özbekistonda yaşaydi"); // text-level 2026
});

test("R3 suffix-aware alias matching", () => {
  const toshkent = new Set([strictKey("Toshkent")]);
  for (const w of ["Toshkentda", "Toshkentning", "Тошкентда", "Toshkent-da", "TOSHKENTGA", "Toşkentdagi"]) {
    assert.ok(matchesAlias(w, toshkent), w);
  }
  assert.ok(matchesAlias("Oʻzbekistonga", new Set(["özbekiston"])));
  assert.ok(stemCandidates(strictKey("shahrimizda")).includes("şahar"));
  assert.ok(stemCandidates(strictKey("kitoblarimizni")).includes("kitob"));
  assert.ok(stemCandidates(strictKey("qishlog'i")).includes("qişloq"));
  assert.ok(stemCandidates(strictKey("o'rni")).includes("örin"));
  assert.ok(stemCandidates(strictKey("Google'da")).includes("google"));
  assert.ok(!stemCandidates(strictKey("ma'lumot")).includes("ma"));
  assert.ok(matchesAlias("Termizga", new Set(["termiz"])));
});

// ------------------------------------------------------------------ folding rules of the slice

test("Cyrillic, Latin 1995 and Latin 2026 give one strict key", () => {
  for (const [cyrillic, latin1995, latin2026] of [
    ["Ўзбекистон Республикаси", "Oʻzbekiston Respublikasi", "Özbekiston Respublikasi"],
    ["Солиқ қўмитаси", "Soliq qoʻmitasi", "Soliq qömitasi"],
    ["Шаҳар ҳокимлиги", "Shahar hokimligi", "Şahar hokimligi"],
    ["ғалла", "gʻalla", "ğalla"],
  ]) {
    const key = strictKey(cyrillic);
    assert.equal(strictKey(latin1995), key, latin1995);
    assert.equal(strictKey(latin2026), key, latin2026);
  }
});

test("apostrophe variants and Turkish i fold to one key", () => {
  const key = strictKey("Oʻzbekiston");
  for (const variant of ["O'zbekiston", "O`zbekiston", "O’zbekiston", "O‘zbekiston", "Oʼzbekiston", "O´zbekiston", "Ózbekiston", "O＇zbekiston", "Oʹzbekiston"]) {
    assert.equal(strictKey(variant), key, variant);
  }
  assert.equal(strictKey("İSHONCH"), strictKey("ISHONCH"));
  assert.equal(strictKey("ıshonch"), strictKey("ishonch"));
  assert.equal(foldConfusables("Toșkent"), "Toşkent"); // s-comma -> s-cedilla
});

test("´ is replaced before NFKC (NFKC would turn it into a space and U+0301)", () => {
  assert.equal("´".normalize("NFKC"), " \u{301}");
  assert.equal(strictKey("ma´lumot"), strictKey("maʼlumot"));
  assert.equal(strictKey("ma´lumot"), "maʼlumot");
  assert.equal(keyedWords("ma´lumot").length, 1);
  assert.equal(keyedWords("ma´lumot")[0].strict, "maʼlumot");
});

test("three key tiers with per-token span maps back to the input", () => {
  const input = "«Ўзбекистон» ва Узбекистон, Oʻzbekiston!";
  const texts = tierTexts(input);
  assert.equal(texts.strict.text, "«özbekiston» va uzbekiston, özbekiston!");
  assert.equal(texts.loose.text, "«ozbekiston» va uzbekiston, ozbekiston!");
  assert.equal(texts.keyboard.text, "«uzbekiston» va uzbekiston, ozbekiston!"); // Latin words keep the loose key
  for (const tier of ["strict", "loose", "keyboard"]) {
    const t = texts[tier];
    assert.equal(t.starts.length, t.text.length);
    assert.equal(t.ends.length, t.text.length);
    assert.equal(t.sources.length, t.text.length);
    for (const word of texts.words) {
      const at = t.starts.indexOf(word.start);
      assert.notEqual(at, -1, `${tier}: ${word.text}`);
      assert.equal(input.slice(t.starts[at], t.ends[at]), word.text);
    }
  }
  assert.deepEqual(
    texts.words.map((w) => [w.text, w.cyrillic]),
    [["Ўзбекистон", true], ["ва", true], ["Узбекистон", true], ["Oʻzbekiston", false]],
  );
});

test("«Узбекистон», «Ўзбекистон» and «Oʻzbekiston» share one keyboard key; Latin «Uzbekiston» has no keyboard tier", () => {
  const keys = ["Узбекистон", "Ўзбекистон", "Oʻzbekiston"].map((name) => keyboardKey(strictKey(name)));
  assert.deepEqual(keys, ["uzbekiston", "uzbekiston", "uzbekiston"]);
  const latin = keyedWords("Uzbekiston")[0];
  assert.equal(latin.cyrillic, false);
  assert.equal(latin.keyboard, latin.loose);
  const alias = literalPattern("Ўзбекистон");
  assert.deepEqual(findAtTier("Uzbekiston", alias, "keyboard", { context: "alias" }), []);
  assert.deepEqual(matchTiered("Uzbekiston", alias, { context: "alias" }), []);
});

// ------------------------------------------------------------------ tiered matching (§6.1 item 2)

const NEGATION_YOQ = tierPattern("yöq", { keyboardGuard: /^й[уў][кқ]/iu });
const DENIAL_YOLGON = tierPattern("yolğon");
const DENIAL_NOTOGRI = tierPattern("notöğri");
const LAST_WEEK = tierPattern(String.raw`ötgan\s+hafta`, { looseSynonyms: { hafta: ["xafta"] } });
const ALIAS_UZBEKISTAN = literalPattern("Ўзбекистон");

function hits(input, pattern, context) {
  return matchTiered(input, pattern, { context }).map((hit) => [hit.tier, hit.text, hit.start, hit.end, hit.aboveBase]);
}

test("tier patterns derive loose and keyboard forms from the strict source", () => {
  assert.deepEqual([NEGATION_YOQ.strict, NEGATION_YOQ.loose, NEGATION_YOQ.keyboard], ["yöq", "yoq", "yuk"]);
  assert.equal(LAST_WEEK.loose, String.raw`otgan\s+(?:hafta|xafta)`);
  assert.equal(LAST_WEEK.keyboard, String.raw`utgan\s+xafta`);
  assert.deepEqual([ALIAS_UZBEKISTAN.strict, ALIAS_UZBEKISTAN.loose, ALIAS_UZBEKISTAN.keyboard], ["özbekiston", "ozbekiston", "uzbekiston"]);
  assert.throws(() => tierPattern("[şs]ahar"), /character class/);
  assert.throws(() => tierPattern("yöq", { looseSynonyms: { hafta: ["xafta"] } }), /does not occur/);
});

test("negation markers: strict, loose and keyboard tiers with the original-token guard", () => {
  assert.deepEqual(hits("Бензин йўқ", NEGATION_YOQ, "marker"), [["strict", "йўқ", 7, 10, false]]);
  assert.deepEqual(hits("Benzin yoʻq", NEGATION_YOQ, "marker"), [["strict", "yoʻq", 7, 11, false]]);
  assert.deepEqual(hits("Benzin yoq", NEGATION_YOQ, "marker"), [["loose", "yoq", 7, 10, true]]);
  assert.deepEqual(hits("Бензин йук", NEGATION_YOQ, "marker"), [["keyboard", "йук", 7, 10, true]]);
  assert.deepEqual(hits("Бензин йуқ", NEGATION_YOQ, "marker"), [["keyboard", "йуқ", 7, 10, true]]);
  // «юк» (cargo) has the keyboard key "yuk" too; the guard on the original token rejects it.
  assert.deepEqual(hits("Бензин йўқ, юк кўп", NEGATION_YOQ, "marker"), [["strict", "йўқ", 7, 10, false]]);
  for (const negative of ["Bu menga yoqadi", "yoqimli", "yoqilgʻi narxi", "Ёкилги нархи", "Damas", "Юк машиналари", "Бензин бор"]) {
    assert.deepEqual(hits(negative, NEGATION_YOQ, "marker"), [], negative);
  }
});

test("a short keyboard marker without a guard is rejected", () => {
  const unguarded = tierPattern("yöq");
  assert.deepEqual(hits("Бензин йук", unguarded, "marker"), []);
  assert.deepEqual(hits("Benzin yoq", unguarded, "marker"), [["loose", "yoq", 7, 10, true]]);
});

test("denial markers on the loose tier", () => {
  assert.deepEqual(hits("Бу хабар ёлгон", DENIAL_YOLGON, "marker"), [["loose", "ёлгон", 9, 14, true]]);
  assert.deepEqual(hits("Bu xabar yolgon", DENIAL_YOLGON, "marker"), [["loose", "yolgon", 9, 15, true]]);
  assert.deepEqual(hits("Bu xabar yolgʻon", DENIAL_YOLGON, "marker"), [["strict", "yolgʻon", 9, 16, false]]);
  assert.deepEqual(hits("Бу хабар ёлғон", DENIAL_YOLGON, "marker"), [["strict", "ёлғон", 9, 14, false]]);
  assert.deepEqual(hits("Bu xabar notogri", DENIAL_NOTOGRI, "marker"), [["loose", "notogri", 9, 16, true]]);
  assert.deepEqual(hits("Bu xabar notoʻgʻri", DENIAL_NOTOGRI, "marker"), [["strict", "notoʻgʻri", 9, 18, false]]);
});

test("relative dates: «oʻtgan hafta» strict, «otgan hafta» and «otgan xafta» loose, «утган хафта» keyboard", () => {
  assert.deepEqual(hits("oʻtgan hafta", LAST_WEEK, "marker"), [["strict", "oʻtgan hafta", 0, 12, false]]);
  assert.deepEqual(hits("ўтган ҳафта", LAST_WEEK, "marker"), [["strict", "ўтган ҳафта", 0, 11, false]]);
  assert.deepEqual(hits("otgan hafta", LAST_WEEK, "marker"), [["loose", "otgan hafta", 0, 11, true]]);
  assert.deepEqual(hits("otgan xafta", LAST_WEEK, "marker"), [["loose", "otgan xafta", 0, 11, true]]);
  assert.deepEqual(hits("Нарх утган хафта ошди", LAST_WEEK, "marker"), [["keyboard", "утган хафта", 5, 16, true]]);
  assert.deepEqual(hits("Kelgusi hafta", LAST_WEEK, "marker"), []);
});

test("aliases: keyboard only in a sentence without ў қ ғ ҳ; loose is the base tier", () => {
  assert.deepEqual(hits("Узбекистон", ALIAS_UZBEKISTAN, "alias"), [["keyboard", "Узбекистон", 0, 10, true]]);
  assert.deepEqual(hits("Ozbekiston", ALIAS_UZBEKISTAN, "alias"), [["loose", "Ozbekiston", 0, 10, false]]);
  assert.deepEqual(hits("Oʻzbekiston", ALIAS_UZBEKISTAN, "alias"), [["strict", "Oʻzbekiston", 0, 11, false]]);
  // The sentence has ў, so the author types with an Uzbek layout: the keyboard alias is not applied.
  assert.deepEqual(hits("Ўзбекистон ва Узбекистон", ALIAS_UZBEKISTAN, "alias"), [["strict", "Ўзбекистон", 0, 10, false]]);
  // Another sentence without ў қ ғ ҳ may use the keyboard tier.
  assert.deepEqual(hits("Ўзбекистон катта.\nУзбекистон гузал", ALIAS_UZBEKISTAN, "alias"), [
    ["strict", "Ўзбекистон", 0, 10, false],
    ["keyboard", "Узбекистон", 18, 28, true],
  ]);
  // Markers use the keyboard tier for any Cyrillic token, even next to ў қ ғ ҳ.
  assert.deepEqual(hits("Қишлоқда бензин йук", NEGATION_YOQ, "marker"), [["keyboard", "йук", 16, 19, true]]);
  // Russian and English texts never use the keyboard tier.
  assert.deepEqual(matchTiered(tierTexts("Узбекистон", "ru"), ALIAS_UZBEKISTAN, { context: "alias" }), []);
});

test("every occurrence keeps the first tier it matched on", () => {
  const input = "Benzin yoʻq, gaz yoq, suv йук";
  assert.deepEqual(hits(input, NEGATION_YOQ, "marker").map(([tier, text]) => [tier, text]), [
    ["strict", "yoʻq"],
    ["loose", "yoq"],
    ["keyboard", "йук"],
  ]);
  // The same span never appears twice: «yoʻq» also matches the loose form, but strict already took it.
  assert.equal(findAtTier(input, NEGATION_YOQ, "loose", { context: "marker" }).length, 2);
});

function seededWords(seed, length) {
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const letters = "абвгдеёжзийклмнопрстуфхцчшъэюяўқғҳ'ʻ";
  let out = "";
  while (out.length < length - 6) {
    const size = 3 + Math.floor(random() * 3);
    for (let i = 0; i < size; i += 1) out += letters[Math.floor(random() * letters.length)];
    out += " ";
  }
  return out;
}

test("hostile input stays fast (ReDoS bound from §6.1: 5 000 characters within 50 ms per operation)", () => {
  const inputs = [
    "o'".repeat(2_500),
    "gʻ".repeat(2_500),
    "а".repeat(4_999) + "!",
    "ўқ ".repeat(1_666),
    "'".repeat(5_000),
    "Oʻzbekiston".repeat(454),
    "Тoшкент Toшkent ".repeat(312),
    seededWords(20261213, 5_000),
  ];
  const operations = [
    ["strictKey", (input) => strictKey(input)],
    ["tierTexts", (input) => tierTexts(input)],
    ...[NEGATION_YOQ, DENIAL_YOLGON, LAST_WEEK].map((pattern, index) => [
      `marker ${index}`,
      (input, texts) => matchTiered(texts, pattern, { context: "marker" }),
    ]),
    ["alias", (input, texts) => matchTiered(texts, ALIAS_UZBEKISTAN, { context: "alias" })],
  ];
  for (const input of inputs) {
    assert.ok(input.length <= 5_000 && input.length > 4_900);
    const texts = tierTexts(input);
    for (const [name, operation] of operations) {
      let best = Infinity;
      for (let run = 0; run < 3; run += 1) {
        const started = performance.now();
        operation(input, texts);
        best = Math.min(best, performance.now() - started);
      }
      assert.ok(best < 50, `${name} on ${JSON.stringify(input.slice(0, 12))}…: ${best.toFixed(1)} ms`);
    }
  }
});
