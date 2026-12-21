import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "../lib/server/analysis-search.ts";
import { oppositeWord } from "../lib/server/claim-negation.ts";
import { DEFAULT_GEMINI_MODEL } from "../lib/server/gemini-review-core.ts";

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
