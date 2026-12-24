import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { agreeingDate, dateMentions } from "#src/modules/language/domain/rules/dates.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const read = text => dateMentions(text).map(date => [date.year, date.month ?? 0, date.day ?? 0].join("-"));

test("dates are read the way Uzbek, Russian and English texts write them", () => {
  for (const text of [
    "2023-yil 30-aprelda", "2023-yilning 30-aprel kuni", "30-aprel 2023-yil", "2023 yil 30 aprel",
    "2023 йил 30 апрель куни", "2023 йил 30 апрелда", "30 апреля 2023 года", "30 апреля 2023 г.",
    "on 30 April 2023", "April 30, 2023", "30th of April, 2023", "30.04.2023", "2023-04-30",
  ]) assert.deepEqual(read(text), ["2023-4-30"], text);
  for (const text of ["2023-yil aprel oyida", "2023 йил апрель ойида", "в апреле 2023 года", "in April 2023", "aprel oyida 2023-yil"]) {
    assert.deepEqual(read(text), ["2023-4-0"], text);
  }
  for (const text of ["2023-yilda", "2023 йилда", "в 2023 году", "in 2023"]) assert.deepEqual(read(text), ["2023-0-0"], text);
  assert.deepEqual(read("O'zbekiston 1991-yil 31-avgustda mustaqillikni e'lon qilgan."), ["1991-8-31"]);
  assert.deepEqual(read("adopted on 30 April 2023 and in force from 1 May 2023"), ["2023-4-30", "2023-5-1"]);
});

test("a number or a word that only looks like a date is not read as one", () => {
  assert.deepEqual(read("31.02.2023"), []);
  assert.deepEqual(read("12 800 so'm"), []);
  assert.deepEqual(read("майор 2023 года"), ["2023-0-0"]);
  assert.deepEqual(read("1,2023 foiz"), []);
});

const RU = "В апреле 2023 года в Узбекистане на референдуме приняли новую редакцию Конституции.";
const RU_EXACT = "30 апреля 2023 года в Узбекистане на референдуме приняли новую редакцию Конституции.";
const EN_SOURCE = "The present new version of the Constitution of the Republic of Uzbekistan was adopted by popular vote at the referendum of the Republic of Uzbekistan held on April 30, 2023.";

test("a replacement that only makes the date more exact agrees with the claim", () => {
  assert.equal(agreeingDate(RU, RU_EXACT, [EN_SOURCE]), "30 апреля 2023 года");
  assert.equal(agreeingDate(
    "2023-yil aprel oyida O'zbekistonda referendumda yangi tahrirdagi Konstitutsiya qabul qilindi.",
    "2023-yil 30-aprelda O‘zbekistonda referendumda yangi tahrirdagi Konstitutsiya qabul qilindi.",
    ["2023-yil 30-aprel kuni o‘tkazilgan referendumda yangi tahrirdagi Konstitutsiya qabul qilindi."],
  ), "2023-yil 30-aprelda");
  assert.equal(agreeingDate(
    "2023 йил апрель ойида Ўзбекистонда референдум ўтказилди.", "2023 йил 30 апрелда Ўзбекистонда референдум ўтказилди.",
    ["Референдум 30.04.2023 куни ўтказилди."],
  ), "2023 йил 30 апрелда");
  assert.equal(agreeingDate(
    "Uzbekistan adopted a new version of its Constitution in 2023.", "Uzbekistan adopted a new version of its Constitution on 30 April 2023.",
    [EN_SOURCE],
  ), "30 April 2023");
});

test("a different date, a changed word or an unquoted date is still a contradiction", () => {
  const no = (claim, replacement, passages = [EN_SOURCE]) => assert.equal(agreeingDate(claim, replacement, passages), null, claim);
  no(RU.replace("апреле", "мае"), RU_EXACT);
  no(RU.replace("2023", "2022"), RU_EXACT);
  no("5 апреля 2023 года в Узбекистане на референдуме приняли новую редакцию Конституции.", RU_EXACT);
  no(RU, RU_EXACT.replace("приняли", "отклонили"));
  no(RU, RU_EXACT.replace("приняли", "не приняли"));
  no(RU, RU_EXACT, ["The new version of the Constitution was adopted at a referendum."]);
  no(RU, RU_EXACT, ["The referendum was held on April 30, 2022."]);
  no(RU, RU_EXACT.replace("30 апреля 2023 года", "30 апреля и 1 мая 2023 года"));
  // The claim already names the day: nothing is "more exact".
  no(RU_EXACT, RU_EXACT);
  // No year in the claim: "in April" of which year is not known.
  no("В апреле в Узбекистане приняли Конституцию.", "30 апреля 2023 года в Узбекистане приняли Конституцию.");
});

test("the date may move in the sentence, but the other words keep their order", () => {
  assert.equal(agreeingDate("Uzbekistan defeated Qatar in 2023.", "On 30 April 2023 Uzbekistan defeated Qatar.", [EN_SOURCE]), "30 April 2023");
  assert.equal(agreeingDate("In 2023 Uzbekistan defeated Qatar.", "On 30 April 2023 Qatar defeated Uzbekistan.", [EN_SOURCE]), null);
});

test("a date that sets a limit is never treated as only more exact", () => {
  for (const [claim, replacement] of [
    ["The law has been in force since 2023.", "The law has been in force since 30 April 2023."],
    ["The law was adopted before 2023.", "The law was adopted before 30 April 2023."],
    ["Закон действует с 2023 года.", "Закон действует с 30 апреля 2023 года."],
    ["Закон приняли до апреля 2023 года.", "Закон приняли до 30 апреля 2023 года."],
    ["Qonun 2023-yildan kuchga kirgan.", "Qonun 2023-yil 30-apreldan kuchga kirgan."],
    ["Qonun 2023-yilgacha amal qilgan.", "Qonun 2023-yil 30-aprelgacha amal qilgan."],
    ["Qonun 2023-yil aprel oyidan keyin qabul qilingan.", "Qonun 2023-yil 30-apreldan keyin qabul qilingan."],
    ["Қонун 2023 йилдан кучга кирган.", "Қонун 2023 йил 30 апрелдан кучга кирган."],
  ]) assert.equal(agreeingDate(claim, replacement, [EN_SOURCE, "30.04.2023"]), null, claim);
});

/** One claim that a stand-in for Gemini calls false, offering a replacement. */
async function check({ text, replacement, inputLanguage, locale = "uz", source = EN_SOURCE, quote = source, replacementQuote = quote }) {
  const reply = {
    label: "FAKE", certainty: "high", coverage: "complete",
    explanation: "Manbalarda referendum 2023 yil 30 aprelda o'tkazilgani ko'rsatilgan.",
    warningSigns: ["Sana manbalarga mos kelmaydi."],
    claims: [{ quote: text, kind: "FACTUAL", assessment: "CONTRADICTED", explanation: "Manbalarda referendum 2023 yil 30 aprelda o'tkazilgani ko'rsatilgan.",
      evidence: [{ sourceId: "source-1", quote }], correction: { text: replacement, evidence: [{ sourceId: "source-1", quote: replacementQuote }] } }],
  };
  return requestAnalysisAssessment({
    text, locale, inputLanguage, tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input) => String(input).startsWith("https://api.tavily.com/")
      ? Response.json({ query: "q", results: [{ title: "Constitution", url: "https://gov.uz/en/pages/constitution", content: source }] })
      : Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }),
  });
}

test("the claim the live site called false is supported: the source only gives the day", async () => {
  const result = await check({ text: RU, replacement: RU_EXACT, inputLanguage: "ru" });
  const [claim] = result.claims;
  assert.equal(claim.assessment, "SUPPORTED");
  assert.equal(claim.correction, null);
  assert.equal(claim.needsExternalVerification, false);
  assert.equal(result.label, "REAL");
  // Code changed the verdict, so it is not shown as the model's most certain one.
  assert.equal(result.certainty, "medium");
  assert.match(claim.explanation, /30 апреля 2023 года/u);
  // Nothing the model wrote while it believed the claim false stays beside "supported".
  assert.doesNotMatch(result.explanation, /ko'rsatilgan/u);
  assert.match(result.explanation, /tasdiqlaydi/u);
  assert.deepEqual(result.warningSigns, []);
  assert.equal(claim.evidence.length, 1);
  assert.equal(claim.evidence[0].quote, EN_SOURCE);
});

test("the reason is written in the interface language", async () => {
  for (const [locale, words] of [["uz", /aniqroq sana/u], ["ru", /более точную дату/u], ["en", /more exact date/u]]) {
    const result = await check({ text: RU, replacement: RU_EXACT, inputLanguage: "ru", locale });
    assert.match(result.claims[0].explanation, words, locale);
  }
});

test("an Uzbek claim keeps its support under the year rule, in both scripts", async () => {
  const latin = await check({
    text: "2023-yil aprel oyida O'zbekistonda referendumda yangi tahrirdagi Konstitutsiya qabul qilindi.",
    replacement: "2023-yil 30-aprelda O'zbekistonda referendumda yangi tahrirdagi Konstitutsiya qabul qilindi.",
    inputLanguage: "uz", source: "Yangi tahrirdagi Konstitutsiya 2023-yil 30-aprel kuni o‘tkazilgan referendumda qabul qilindi.",
  });
  assert.equal(latin.claims[0].assessment, "SUPPORTED");
  assert.equal(latin.label, "REAL");
  const cyrillic = await check({
    text: "2023 йил апрель ойида Ўзбекистонда референдум ўтказилди.", replacement: "2023 йил 30 апрелда Ўзбекистонда референдум ўтказилди.",
    inputLanguage: "uz", source: "Референдум 2023 йил 30 апрель куни ўтказилди ва Конституция қабул қилинди.",
  });
  assert.equal(cyrillic.claims[0].assessment, "SUPPORTED");
  assert.equal(cyrillic.label, "REAL");
});

test("a wrong month, a wrong year and a changed fact stay contradicted with their replacement", async () => {
  for (const text of [RU.replace("апреле", "мае"), RU.replace("2023", "2022"), RU.replace("приняли", "отклонили")]) {
    const result = await check({ text, replacement: RU_EXACT, inputLanguage: "ru" });
    assert.equal(result.claims[0].assessment, "CONTRADICTED", text);
    assert.equal(result.claims[0].correction.text, RU_EXACT, text);
    assert.equal(result.label, "FAKE", text);
    assert.equal(result.certainty, "high", text);
    assert.equal(result.warningSigns.length, 1, text);
  }
});

test("the exact date must be in a quoted passage, not only in the model's replacement", async () => {
  const source = "The new version of the Constitution was adopted at a referendum. The vote took place on April 30, 2023.";
  const unquoted = await check({ text: RU, replacement: RU_EXACT, inputLanguage: "ru", source,
    quote: "The new version of the Constitution was adopted at a referendum." });
  assert.equal(unquoted.claims[0].assessment, "CONTRADICTED");
  // Quoted only under the replacement: that passage becomes the claim's evidence.
  const underReplacement = await check({ text: RU, replacement: RU_EXACT, inputLanguage: "ru", source,
    quote: "The new version of the Constitution was adopted at a referendum.", replacementQuote: "The vote took place on April 30, 2023." });
  assert.equal(underReplacement.claims[0].assessment, "SUPPORTED");
  assert.equal(underReplacement.claims[0].evidence[0].quote, "The vote took place on April 30, 2023.");
  assert.equal(underReplacement.claims[0].evidence.length, 2);
});

test("a source that groups digits still shows the number an Uzbek claim names", async () => {
  const reply = {
    label: "REAL", certainty: "high", coverage: "complete", explanation: "Manbalar buni to‘liq tasdiqlaydi.", warningSigns: [],
    claims: [{ quote: "Chipta narxi 1500 so‘m.", kind: "FACTUAL", assessment: "SUPPORTED", explanation: "Manbalar buni to‘liq tasdiqlaydi.",
      evidence: [{ sourceId: "source-1", quote: "Chipta narxi 1 500 so‘m etib belgilandi." }], correction: null }],
  };
  const result = await requestAnalysisAssessment({
    text: "Chipta narxi 1500 so‘m.", locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input) => String(input).startsWith("https://api.tavily.com/")
      ? Response.json({ query: "q", results: [{ title: "Metro", url: "https://gov.uz/uz/news/metro", content: "Chipta narxi 1 500 so‘m etib belgilandi." }] })
      : Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }),
  });
  assert.equal(result.claims[0].assessment, "SUPPORTED");
  assert.equal(result.label, "REAL");
});
