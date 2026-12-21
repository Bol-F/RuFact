import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "../lib/server/analysis-search.ts";
import { claimReach, claimsCoverShortText, claimsCoverText } from "../lib/claim-text.ts";
import { DEFAULT_GEMINI_MODEL, EVERY_DETAIL_RULE, FILLER_RULE } from "../lib/server/gemini-review-core.ts";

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
    ["Narxlar oshdi", `Narxlar oshdi tarqating${",".repeat(200_000)}`, "filler"],
    ["Narxlar oshdi", `${"( ".repeat(100_000)}tarqating Narxlar oshdi`, "filler"],
    ["Narxlar oshdi", `Narxlar oshdi${"!".repeat(200_000)} x`, "partial"],
    ["Narxlar oshdi", `Narxlar oshdi ${"tarqating! ".repeat(20_000)}`, "filler"],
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
