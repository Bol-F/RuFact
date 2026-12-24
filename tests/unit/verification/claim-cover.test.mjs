import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { claimReach, claimsCoverShortText, claimsCoverText } from "#src/modules/verification/domain/claim-text.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { EVERY_DETAIL_RULE, FILLER_RULE } from "#src/modules/verification/application/judge-prompt.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.

test("a call to share, an urgency label, a link, an @name and an emoji do not leave a post partly checked", () => {
  for (const [quote, text] of [
    ["Amir Temur 1336-yilda tug'ilgan", "SHOSHILINCH!!! Amir Temur 1336-yilda tug'ilgan, buni hammaga yuboring!"],
    ["O'zbekiston 1992-yilda BMTga a'zo bo'lgan!", "Tezda tarqating!!! O'zbekiston 1992-yilda BMTga a'zo bo'lgan!"],
    ["Toshkent O‘zbekiston poytaxti.", "⚡️ TEZKOR: Toshkent O‘zbekiston poytaxti. 👉 https://t.me/kanal/123 #tezkor @kanal_uz"],
    ["Тошкент Ўзбекистон пойтахти", "ШОШИЛИНЧ! Тошкент Ўзбекистон пойтахти. Дўстларингизга улашинг!"],
    ["Ташкент — столица Узбекистана", "❗️Срочно: Ташкент — столица Узбекистана. Перешлите всем!"],
    ["Tashkent is the capital of Uzbekistan", "BREAKING: Tashkent is the capital of Uzbekistan. Please share!"],
    ["Narxlar oshdi", "Narxlar oshdi — tarqating!!!"],
  ]) {
    assert.equal(claimReach([quote], text), "filler", text);
    assert.equal(claimsCoverText([quote], text), true, text);
  }
  assert.equal(claimReach(["Toshkent poytaxt."], "Toshkent poytaxt."), "whole");
  assert.equal(claimReach(["Toshkent poytaxt"], "Toshkent poytaxt!!!"), "whole");
});

test("any other word outside the quoted claims still leaves the text partly checked", () => {
  for (const [quotes, text] of [
    [["Toshkent poytaxt"], "Toshkent poytaxt. Samarqand ham poytaxt. Tarqating!"],
    // A tag that names a place can carry part of the claim.
    [["Toshkentda zilzila bo'ldi"], "Toshkentda zilzila bo'ldi #Samarqand"],
    [["Narxlar oshdi"], "Narxlar oshdi, bu muhim emas"],
    [["Narxlar oshdi"], "Narxlar 20% oshdi, tarqating"],
    [["Narxlar oshdi"], "Narxlar oshdi emas, tarqating"],
    // A forgiven word never forgives a sign, a decimal point or an apostrophe.
    [["5 degrees"], "-5 degrees #news"],
    [["5 degrees", "10 maximum"], "-5 degrees; 10 maximum"],
    [["2", "5 degrees", "10 maximum"], "2.5 degrees; 10 maximum"],
    [["O", "zbekiston", "Tashkent"], "O'zbekiston; Tashkent"],
    [["Toshkent poytaxt"], "Toshkent poytaxt, share prices fell"],
  ]) assert.equal(claimReach(quotes, text), "partial", text);
  assert.equal(claimsCoverShortText(["-5 degrees", "10 maximum"], "-5 degrees; 10 maximum."), true);
});

test("a long run of marks beside a forgiven word is read in one pass", () => {
  // Each shape made the first version rescan the run for every mark in it.
  for (const [quote, text, want] of [
    ["Narxlar oshdi", `Narxlar oshdi tarqating${"!".repeat(200_000)}x`, "partial"],
    ["Narxlar oshdi", `Narxlar oshdi, tarqating${",".repeat(200_000)}`, "filler"],
    ["Narxlar oshdi", `${"( ".repeat(100_000)}tarqating: Narxlar oshdi`, "filler"],
    ["Narxlar oshdi", `Narxlar oshdi${"!".repeat(200_000)} x`, "partial"],
    ["Narxlar oshdi", `Narxlar oshdi! ${"tarqating! ".repeat(20_000)}`, "filler"],
    // Label words in a row with no mark between them, and long gaps: each side is still decided in one pass.
    ["Narxlar oshdi", `Narxlar oshdi. ${"tarqating ".repeat(20_000)}`, "filler"],
    ["Narxlar oshdi", `Narxlar oshdi ${"tarqating ".repeat(20_000)}`, "partial"],
    ["Narxlar oshdi", `Narxlar oshdi.${" ".repeat(200_000)}tarqating${" ".repeat(200_000)}`, "filler"],
    ["Narxlar oshdi", `Narxlar oshdi. ${"\u{1F525}5 ".repeat(40_000)}`, "partial"],
    ["Narxlar oshdi", `Narxlar oshdi. https://t.me/${"a/".repeat(100_000)}`, "filler"],
    ["Narxlar oshdi", `Narxlar oshdi. ${"@a_b_".repeat(40_000)}`, "partial"],
  ]) {
    const started = performance.now();
    assert.equal(claimReach([quote], text), want);
    // One pass takes a few milliseconds here; the rescan took minutes. The bound is far from both.
    assert.ok(performance.now() - started < 5_000, `${Math.round(performance.now() - started)} ms`);
  }
});

const SOURCE = "Amir Temur 1336-yil 9-aprelda Kesh yaqinidagi Xoja Ilgʻor qishlogʻida tugʻilgan.";
async function check(text, { quote, coverage = "partial", label = "UNSURE", assessment = "SUPPORTED" }) {
  let instruction = "";
  const reply = {
    label, certainty: "high", coverage, explanation: "Manbada Amir Temurning 1336-yilda tugʻilgani yozilgan.", warningSigns: [],
    claims: [{ quote, kind: "FACTUAL", assessment, explanation: "Manbada Amir Temurning 1336-yilda tugʻilgani yozilgan.",
      evidence: assessment === "SUPPORTED" ? [{ sourceId: "source-1", quote: SOURCE }] : [], correction: null }],
  };
  const result = await requestAnalysisAssessment({
    text, locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input, init) => {
      if (String(input).startsWith("https://api.tavily.com/")) return Response.json({ query: "q", results: [{ title: "Amir Temur", url: "https://gov.uz/uz/pages/temur", content: SOURCE }] });
      instruction = JSON.parse(init.body).systemInstruction.parts[0].text;
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] });
    },
  });
  return { result, instruction };
}

test("a true fact inside a loud post is confirmed, though the model called the post partly checked", async () => {
  const { result, instruction } = await check("SHOSHILINCH!!! Amir Temur 1336-yilda tug'ilgan, buni hammaga yuboring!", { quote: "Amir Temur 1336-yilda tug'ilgan" });
  assert.ok(instruction.includes(FILLER_RULE));
  assert.ok(instruction.includes(EVERY_DETAIL_RULE));
  assert.equal(result.coverage, "complete");
  assert.equal(result.label, "REAL");
  // Code widened what the model said, so the answer is not shown as its most certain one.
  assert.equal(result.certainty, "medium");
  assert.equal(result.claims[0].quote, "Amir Temur 1336-yilda tug'ilgan");
});

test("one sentence with a label: a quotation without the label is taken as the whole statement", async () => {
  const text = "TEZKOR: Amir Temur 1336-yilda tug'ilgan";
  const { result } = await check(text, { quote: "Amir Temur 1336-yilda tug'ilgan", coverage: "complete", label: "REAL" });
  assert.equal(result.label, "REAL");
  assert.equal(result.claims[0].quote, text);
  // Leaving out a word that is not forgiven is still refused.
  const cut = await check("Bugun Amir Temur 1336-yilda tug'ilgan", { quote: "Amir Temur 1336-yilda tug'ilgan", coverage: "complete", label: "REAL" });
  assert.equal(cut.result.status, "unavailable");
});

test("a second fact the model left out, or an unconfirmed one, still stops a confirmation", async () => {
  const second = await check("SHOSHILINCH!!! Amir Temur 1336-yilda tug'ilgan. U Samarqandda vafot etgan. Tarqating!", { quote: "Amir Temur 1336-yilda tug'ilgan" });
  assert.equal(second.result.coverage, "partial");
  assert.equal(second.result.label, "UNSURE");
  const unconfirmed = await check("SHOSHILINCH!!! Amir Temur 1336-yilda tug'ilgan, buni hammaga yuboring!", { quote: "Amir Temur 1336-yilda tug'ilgan", assessment: "UNVERIFIED" });
  assert.equal(unconfirmed.result.label, "UNSURE");
  // With nothing forgiven, the model's own "partly checked" stands.
  const plain = await check("Amir Temur 1336-yilda tug'ilgan.", { quote: "Amir Temur 1336-yilda tug'ilgan." });
  assert.equal(plain.result.coverage, "partial");
  assert.equal(plain.result.label, "UNSURE");
});

test("a mark that changes a number is never forgiven beside a label", () => {
  for (const text of [
    "TEZKOR: \u20135 daraja sovuq kutilmoqda", "TEZKOR: \u20145 daraja sovuq kutilmoqda", "TEZKOR: -5 daraja sovuq kutilmoqda",
    "TEZKOR: \u22125 daraja sovuq kutilmoqda", "TEZKOR: \u2014 5 daraja sovuq kutilmoqda", "TEZKOR: - 5 daraja sovuq kutilmoqda",
    "TEZKOR: .5 daraja sovuq kutilmoqda", "TEZKOR: ,5 daraja sovuq kutilmoqda", "TEZKOR: *5 daraja sovuq kutilmoqda",
  ]) assert.equal(claimReach(["5 daraja sovuq kutilmoqda"], text), "partial", text);
  // A dash between words, and a mark that is not glued to the number, only separate.
  for (const text of ["TEZKOR \u2014 Toshkentda 5 daraja sovuq", "TEZKOR - Toshkentda 5 daraja sovuq", "TEZKOR, Toshkentda 5 daraja sovuq", "TEZKOR. Toshkentda 5 daraja sovuq"]) {
    assert.equal(claimReach(["Toshkentda 5 daraja sovuq"], text), "filler", text);
  }
  assert.equal(claimReach(["5 kishi halok bo'ldi"], "TEZKOR: 5 kishi halok bo'ldi"), "filler");
});

test("a pictograph that says something about the claim is not decoration", () => {
  for (const text of [
    "\u27965 daraja sovuq", "\u2795 5 daraja sovuq", "\u274C 5 daraja sovuq", "\u{1F6AB} 5 daraja sovuq", "\u{1F4C9} 5 daraja sovuq",
    "\u{1F53B} 5 daraja sovuq", "\u{1F4AF} 5 daraja sovuq", "\u{1F44E} 5 daraja sovuq", "\u2B07\uFE0F 5 daraja sovuq",
    // An ordinary one, but glued to the number.
    "\u{1F525}5 daraja sovuq",
    // A joiner or a variation mark standing alone is no pictograph and forgives nothing.
    "\u200D\u2014 5 daraja sovuq", "\uFE0F 5 daraja sovuq", "\u200D 5 daraja sovuq",
  ]) assert.equal(claimReach(["5 daraja sovuq"], text), "partial", JSON.stringify(text));
  for (const text of ["\u{1F525} 5 daraja sovuq", "\u26A1\uFE0F 5 daraja sovuq \u{1F449}", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467} 5 daraja sovuq", "\u2705 5 daraja sovuq", "5 daraja sovuq \u{1F44D}\u{1F3FD}"]) {
    assert.equal(claimReach(["5 daraja sovuq"], text), "filler", JSON.stringify(text));
  }
});

test("a link ends where its address ends, and an account name is one or two words", () => {
  const quote = "Toshkent O'zbekiston poytaxti.";
  for (const tail of [
    // Blanks that are not spaces glued a second sentence to the link.
    "https://t.me/x\u2800Prezident\u2800iste'foga\u2800chiqdi", "https://t.me/x\u3164Prezident\u3164chiqdi", "https://t.me/x\u200BPrezident\u200Bchiqdi",
    "t.me/x\u2800Prezident\u2800chiqdi", "www.kun.uz\u2800Prezident\u2800chiqdi", "https://kun.uz/a\u00ADPrezident chiqdi",
    "@Prezident_istefoga_chiqdi", "@prezident_istefoga_chiqdi_bugun",
  ]) assert.equal(claimReach([quote], `${quote} ${tail}`), "partial", JSON.stringify(tail));
  for (const tail of ["https://t.me/kanal/123", "https://kun.uz/news/2026/12/21/yangilik?utm_source=tg#top", "t.me/kunuz", "www.gov.uz.", "@kunuz", "@uza_uz", "\u{1F449} @rufact_bot"]) {
    assert.equal(claimReach([quote], `${quote} ${tail}`), "filler", tail);
  }
});

test("a label word inside a sentence is a word of the claim", () => {
  for (const [quote, text] of [
    ["prices fell 5% today.", "Share prices fell 5% today."],
    ["госпитализирован министр.", "Срочно госпитализирован министр."],
    ["убила трёх человек.", "Молния убила трёх человек."],
    ["Toshkentda zilzila bo'ldi", "TEZKOR Toshkentda zilzila bo'ldi"],
    ["Narxlar oshdi", "Narxlar oshdi tarqating"],
    ["Narxlar oshdi", "Narxlar oshdi muhim tarqating!"],
  ]) assert.equal(claimReach([quote], text), "partial", text);
  for (const [quote, text] of [
    ["Госпитализирован министр.", "Срочно! Госпитализирован министр."],
    ["Toshkentda zilzila bo'ldi", "\u26A1\uFE0FTEZKOR\u26A1\uFE0F Toshkentda zilzila bo'ldi"],
    ["Toshkentda zilzila bo'ldi", "Diqqat, diqqat! Toshkentda zilzila bo'ldi"],
    ["Toshkentda zilzila bo'ldi", "#tezkor Toshkentda zilzila bo'ldi"],
    ["Toshkentda zilzila bo'ldi.", "Toshkentda zilzila bo'ldi. Muhim, tarqating"],
    ["Toshkentda zilzila bo'ldi", "Tezkor xabar\nToshkentda zilzila bo'ldi\nHammaga yuboring"],
    ["Toshkentda zilzila bo'ldi", "Breaking news urgent: Toshkentda zilzila bo'ldi"],
  ]) assert.equal(claimReach([quote], text), "filler", text);
});

test("an answer that code had to mend is not shown as the most certain kind", async () => {
  // The label was left out of the quotation and put back by code.
  const relabelled = await check("TEZKOR: Amir Temur 1336-yilda tug'ilgan", { quote: "Amir Temur 1336-yilda tug'ilgan", coverage: "complete", label: "REAL" });
  assert.equal(relabelled.result.label, "REAL");
  assert.equal(relabelled.result.certainty, "medium");
  // Nothing mended: the model's own certainty stands.
  const plain = await check("Amir Temur 1336-yilda tug'ilgan.", { quote: "Amir Temur 1336-yilda tug'ilgan.", coverage: "complete", label: "REAL" });
  assert.equal(plain.result.label, "REAL");
  assert.equal(plain.result.certainty, "high");
  // A minus the model dropped is not mended: the answer is refused.
  const signed = await check("TEZKOR: \u20135 daraja sovuq kutilmoqda", { quote: "5 daraja sovuq kutilmoqda", coverage: "complete", label: "REAL" });
  assert.equal(signed.result.status, "unavailable");
});
