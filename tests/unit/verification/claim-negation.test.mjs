import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { oppositeWord } from "#src/modules/language/domain/rules/negation.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const SOURCE = "Ovul — kichik qishloq, asosan chorvachilik bilan shugʻullanadigan koʻchmanchi xalq, qabila yoxud katta bir oila joylashgan alohida joy.";
const DENIED = "Ovul — kichik qishloq, asosan chorvachilik bilan shugʻullanadigan koʻchmanchi xalq, qabila yoxud katta bir oila joylashmagan alohida joy.";

test("a word that differs from the passage only by a negation, in the same place, is found both ways", () => {
  assert.deepEqual(oppositeWord(DENIED, [SOURCE]), { claim: "joylashmagan", source: "joylashgan" });
  assert.deepEqual(oppositeWord(SOURCE, [DENIED]), { claim: "joylashgan", source: "joylashmagan" });
  // Cyrillic, and apostrophes typed another way.
  assert.deepEqual(oppositeWord("Бу ерда катта бир оила жойлашмаган алоҳида жой.", ["Бу ерда катта бир оила жойлашган алоҳида жой."]),
    { claim: "жойлашмаган", source: "жойлашган" });
  assert.deepEqual(oppositeWord("Oʻzbekiston bu shartnomani imzolamagan davlat", ["O'zbekiston bu shartnomani imzolagan davlat hisoblanadi"]),
    { claim: "imzolamagan", source: "imzolagan" });
  // Any one of the passages is enough.
  assert.deepEqual(oppositeWord(DENIED, ["Boshqa mavzudagi parcha matni.", SOURCE]), { claim: "joylashmagan", source: "joylashgan" });
});

test("the same wording, another place in the sentence, or a word that is not a negation is left alone", () => {
  assert.equal(oppositeWord(SOURCE, [SOURCE]), null);
  assert.equal(oppositeWord(DENIED, [DENIED]), null);
  // "ma" inside a word that has no plain twin in the passage.
  assert.equal(oppositeWord("Toshkentda olma narxi oshdi", ["Toshkentda olma narxi keskin oshdi"]), null);
  assert.equal(oppositeWord("Fotima Toshkentda tugʻilgan", ["Fotima 1990-yilda Toshkentda tugʻilgan"]), null);
  // The plain twin is there, but with other words around it: not the same statement.
  assert.equal(oppositeWord("Bu davlat shartnomani imzolamagan", ["Qoʻshni davlatlar imzolagan hujjatlar roʻyxati"]), null);
  // A passage that has the word both ways is left to the model.
  assert.equal(oppositeWord("katta bir oila joylashmagan alohida joy", ["katta bir oila joylashgan alohida joy, lekin hech kim joylashmagan"]), null);
  assert.equal(oppositeWord("", [SOURCE]), null);
  assert.equal(oppositeWord(DENIED, []), null);
});

async function check(text, { inputLanguage = "uz" } = {}) {
  const reply = {
    label: "REAL", certainty: "high", coverage: "complete", explanation: "Ushbu taʼrif manbadagi jumlaga toʻliq mos keladi.", warningSigns: [],
    claims: [{ quote: text, kind: "FACTUAL", assessment: "SUPPORTED", explanation: "Ushbu taʼrif manbadagi jumlaga toʻliq mos keladi.",
      evidence: [{ sourceId: "source-1", quote: SOURCE }], correction: null }],
  };
  return requestAnalysisAssessment({
    text, locale: "uz", inputLanguage, tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input) => String(input).startsWith("https://api.tavily.com/")
      ? Response.json({ query: "q", results: [{ title: "Ovul", url: "https://gov.uz/uz/pages/ovul", content: SOURCE }] })
      : Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }),
  });
}

test("a claim the model confirmed from a passage that says the opposite is not confirmed", async () => {
  const denied = await check(DENIED);
  assert.equal(denied.label, "UNSURE");
  assert.equal(denied.certainty, "low");
  assert.equal(denied.claims[0].assessment, "UNVERIFIED");
  assert.match(denied.claims[0].explanation, /«joylashmagan».*«joylashgan»/u);
  assert.deepEqual(denied.warningSigns, []);
  // The true sentence is still confirmed, and the rule is for Uzbek text only.
  assert.equal((await check(SOURCE)).label, "REAL");
  assert.equal((await check(DENIED, { inputLanguage: "en" })).label, "REAL");
});

// A verdict with nothing quoted.
const MONEY = "Oʻzbekistonning pul birligi tenge deb ataladi.";
function unquotedChecker(replies) {
  let asked = 0;
  const fetchImpl = async (input) => {
    if (String(input).startsWith("https://api.tavily.com/")) return Response.json({ query: "q", results: [{ title: "Pul oʻtkazmalari", url: "https://kun.uz/news/1", content: "Oʻzbekistonga yuborilayotgan pul oʻtkazmalari hajmi oshdi." }] });
    const reply = replies[Math.min(asked, replies.length - 1)];
    asked += 1;
    return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] });
  };
  return { fetchImpl, count: () => asked };
}
const verdict = (evidence, correction = null) => ({
  label: "FAKE", certainty: "high", coverage: "complete", explanation: "Oʻzbekistonning pul birligi soʻm, tenge esa Qozogʻiston valyutasi.", warningSigns: ["x"],
  claims: [{ quote: MONEY, kind: "FACTUAL", assessment: "CONTRADICTED", explanation: "Oʻzbekistonning pul birligi soʻm, tenge esa Qozogʻiston valyutasi.", evidence, correction }],
});
const ask = (fetchImpl) => requestAnalysisAssessment({
  text: MONEY, locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
  model: DEFAULT_GEMINI_MODEL, record: () => {}, fetchImpl,
});

test("a verdict with no passage is asked for again, and then kept as not confirmed instead of no answer", async () => {
  const twice = unquotedChecker([verdict([], { text: "Oʻzbekistonning pul birligi soʻm deb ataladi.", evidence: [] })]);
  const result = await ask(twice.fetchImpl);
  assert.equal(twice.count(), 2);
  assert.equal(result.status, "complete");
  assert.equal(result.label, "UNSURE");
  assert.equal(result.certainty, "low");
  assert.equal(result.claims[0].assessment, "UNVERIFIED");
  assert.equal(result.claims[0].correction, null);
  assert.deepEqual(result.claims[0].evidence, []);
  assert.match(result.claims[0].explanation, /aniq parcha keltirilmadi/u);
  // The model's own "it is the so'm" is not shown as a fact: nothing was quoted for it.
  assert.doesNotMatch(JSON.stringify(result), /Qozogʻiston valyutasi/u);
});

test("when the second answer quotes a passage, that answer is used", async () => {
  const passage = [{ sourceId: "source-1", quote: "Oʻzbekistonga yuborilayotgan pul oʻtkazmalari hajmi oshdi." }];
  const fixed = unquotedChecker([verdict([]), verdict(passage)]);
  const result = await ask(fixed.fetchImpl);
  assert.equal(fixed.count(), 2);
  assert.equal(result.label, "FAKE");
  assert.deepEqual(result.claims[0].evidence, passage);
});
