import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { agreeingFigure } from "#src/modules/language/domain/rules/figures.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { requestGeminiAssessment } from "#src/modules/verification/infrastructure/gemini-judge.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const AREA = "Oʻzbekiston umumiy maydoni 448,978 km² boʻlib, gʻarbdan sharqqa 1 425 km masofaga choʻzilgan.";
const AREA_SHORT = "Oʻzbekiston umumiy maydoni 448,9 ming km² boʻlib, gʻarbdan sharqqa 1 425 km masofaga choʻzilgan.";
const PAGE = "Respublikaning umumiy maydoni 448,9 ming kilometr kvadratni tashkil etadi, hududi 1 425 kilometrga choʻzilgan.";

test("a rounded source agrees with an exact figure but does not confirm it", () => {
  assert.deepEqual(agreeingFigure(AREA, AREA_SHORT, [PAGE]), { figure: "448,9 ming", confirms: false });
  assert.deepEqual(agreeingFigure("Площадь страны 448 978 км²", "Площадь страны 449 тыс. км²", ["Площадь — 449 тыс. км²."]), { figure: "449 тыс.", confirms: false });
});

test("an exact source confirms a claim that rounds the same figure", () => {
  for (const [claim, replacement, passage, figure] of [
    ["The city has 1.41 million people", "The city has 1,412,000 people", "It has 1,412,000 residents.", "1,412,000"],
    ["Shaharda 86,5 ming kishi yashaydi", "Shaharda 86 512 kishi yashaydi", "Aholisi 86 512 kishi.", "86 512"],
    ["Шаҳарда 86,5 минг киши яшайди", "Шаҳарда 86.512 киши яшайди", "Аҳолиси 86.512 киши.", "86.512"],
  ]) assert.deepEqual(agreeingFigure(claim, replacement, [passage]), { figure, confirms: true }, claim);
});

test("a different figure stays a contradiction", () => {
  for (const [claim, replacement, passage] of [
    // Swapped digits, another size, and a figure that no rounding gives.
    ["Maydoni 484,978 km²", "Maydoni 448,9 ming km²", "Maydoni 448,9 ming km²"],
    ["Aholisi 86,5 ming kishi", "Aholisi 68 512 kishi", "Aholisi 68 512 kishi"],
    ["Aholisi 1 412 000 kishi", "Aholisi 1,4 ming kishi", "Aholisi 1,4 ming kishi"],
    ["Aholisi 448 kishi", "Aholisi 448,9 ming kishi", "Aholisi 448,9 ming kishi"],
    // Rounded too far to be the same figure in any useful sense.
    ["Aholisi 1 449 000 kishi", "Aholisi 1,4 million kishi", "Aholisi 1,4 million kishi"],
    ["Aholisi 5 400 kishi", "Aholisi 5 ming kishi", "Aholisi 5 ming kishi"],
    // Two plain numbers are never the same: years, heights, shares, dates.
    ["U 1928-yilda tugʻilgan", "U 1930-yilda tugʻilgan", "U 1930-yilda tugʻilgan"],
    ["Balandligi 4113 m", "Balandligi 4110 m", "Balandligi 4110 m"],
    ["Partiya 50.1% ovoz oldi", "Partiya 50% ovoz oldi", "Partiya 50% ovoz oldi"],
    // Two figures changed, or another word changed, or the negation dropped.
    [AREA, AREA_SHORT.replace("1 425", "1 245"), PAGE],
    [AREA, AREA_SHORT.replace("Oʻzbekiston", "Qozogʻiston"), PAGE],
    ["Maydoni 448,978 km² emas", "Maydoni 448,9 ming km²", PAGE],
    // A figure used as a limit: 86,512 is not less than 86.5 thousand.
    ["Aholisi 86,5 ming kishidan kam", "Aholisi 86 512 kishidan kam", "Aholisi 86 512 kishi"],
    ["It has less than 86.5 thousand people", "It has less than 86,512 people", "It has 86,512 people"],
    ["Ровно 449 тысяч человек", "Ровно 448 978 человек", "448 978 человек"],
    // No figure at all.
    ["Toshkent poytaxt", "Samarqand poytaxt", "Samarqand poytaxt"],
  ]) assert.equal(agreeingFigure(claim, replacement, [passage]), null, `${claim} / ${replacement}`);
});

test("the figure must stand in a quoted passage, and hostile text is read fast", () => {
  assert.equal(agreeingFigure(AREA, AREA_SHORT, ["Respublika hududi 1 425 kilometrga choʻzilgan."]), null);
  assert.equal(agreeingFigure(AREA, AREA_SHORT, []), null);
  const started = performance.now();
  for (const unit of ["1 ", "111 ", "1,111", "9", "1.1 ming ", "111\u00a0"]) agreeingFigure(unit.repeat(20_000), unit.repeat(20_000) + "x", [unit.repeat(20_000)]);
  assert.ok(performance.now() - started < 3_000, `${Math.round(performance.now() - started)} ms`);
});

async function assess(claim, replacement, passage) {
  const evidence = [{ sourceId: "source-1", quote: passage }];
  const reply = { label: "FAKE", certainty: "high", coverage: "complete", explanation: "Manbada boshqa raqam yozilgan deb hisoblandi.", warningSigns: ["Notoʻgʻri raqam"],
    claims: [{ quote: claim, kind: "FACTUAL", assessment: "CONTRADICTED", explanation: "Manbada boshqa raqam yozilgan deb hisoblandi.", evidence, correction: { text: replacement, evidence } }] };
  return requestGeminiAssessment({ text: claim, locale: "uz", model: DEFAULT_GEMINI_MODEL, apiKey: "figure-test-only-key",
    evidence: { query: claim, sources: [{ id: "source-1", title: "Hudud", url: "https://gov.uz/uz/pages/territory", content: passage }] },
    fetchImpl: async () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }) });
}

test("a true claim with an exact figure is no longer called false because the source rounds it", async () => {
  const rounded = await assess(AREA, AREA_SHORT, PAGE);
  assert.equal(rounded.label, "UNSURE");
  assert.equal(rounded.claims[0].assessment, "UNVERIFIED");
  assert.equal(rounded.claims[0].correction, null);
  assert.match(rounded.claims[0].explanation, /yaxlitlab berilgan: 448,9 ming/u);
  assert.deepEqual(rounded.warningSigns, []);
  const exact = await assess("Shaharda 86,5 ming kishi yashaydi", "Shaharda 86 512 kishi yashaydi", "Shaharda 86 512 kishi yashaydi, deyiladi manbada.");
  assert.equal(exact.label, "REAL");
  assert.equal(exact.certainty, "medium");
  const wrong = await assess("Maydoni 484,978 km² boʻlgan davlat", "Maydoni 448,9 ming km² boʻlgan davlat", "Maydoni 448,9 ming km² boʻlgan davlat haqida.");
  assert.equal(wrong.label, "FAKE");
  assert.ok(wrong.claims[0].correction);
});
