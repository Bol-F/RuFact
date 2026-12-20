import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "../lib/server/analysis-search.ts";
import { AGREEING_DETAIL_RULE, DEFAULT_GEMINI_MODEL } from "../lib/server/gemini-review-core.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const SOURCE = "Sherdor madrasasi 1619-1636 yillarda qurilgan. Uning me’mori Abduljabbor bo‘lgan.";
const WRONG = "Sherdor madrasasi 1599-1636 yillarda qurilgan.";
const RIGHT = "Sherdor madrasasi 1619-1636 yillarda qurilgan.";

/** One claim, judged by a stand-in for Gemini that quotes the source and says what it is told to. */
async function check({ text, inputLanguage = "uz", locale = "uz", assessment = "SUPPORTED", quote = "Sherdor madrasasi 1619-1636 yillarda qurilgan." }) {
  const reply = {
    label: assessment === "SUPPORTED" ? "REAL" : "FAKE", certainty: "high", coverage: "complete",
    explanation: "Barcha ma’lumotlar manbalar bilan to‘liq tasdiqlandi.",
    warningSigns: ["Rasmiy manbalarda tasdiqlangan."],
    claims: [{ quote: text, kind: "FACTUAL", assessment, explanation: "Manbalar buni to‘liq tasdiqlaydi.",
      evidence: [{ sourceId: "source-1", quote }], correction: null }],
  };
  return requestAnalysisAssessment({
    text, locale, inputLanguage, tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input) => String(input).startsWith("https://api.tavily.com/")
      ? Response.json({ query: "q", results: [{ title: "Sherdor", url: "https://uz.wikipedia.org/wiki/Sherdor", content: SOURCE }] })
      : Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }),
  });
}

test("an Uzbek claim with a year that no quoted passage contains is not called supported", async () => {
  const result = await check({ text: WRONG });
  const [claim] = result.claims;
  assert.equal(claim.assessment, "UNVERIFIED");
  assert.equal(claim.needsExternalVerification, true);
  assert.equal(result.label, "UNSURE");
  assert.equal(result.certainty, "low");
  assert.match(claim.explanation, /1599/u);
  assert.doesNotMatch(claim.explanation, /1636/u);
  // Nothing the model wrote about the claim being confirmed may stay beside "not confirmed".
  assert.doesNotMatch(result.explanation, /to‘liq tasdiqlandi/u);
  assert.match(result.explanation, /1599/u);
  assert.deepEqual(result.warningSigns, []);
  // The quoted passage stays, so the reader can see what the source says.
  assert.equal(claim.evidence.length, 1);
});

test("a claim whose years are all quoted stays supported", async () => {
  const result = await check({ text: RIGHT });
  assert.equal(result.claims[0].assessment, "SUPPORTED");
  assert.equal(result.label, "REAL");
  assert.equal(result.certainty, "high");
  assert.equal(result.warningSigns.length, 1);
});

test("the year rule leaves other verdicts and other languages as they were", async () => {
  const contradicted = await check({ text: WRONG, assessment: "CONTRADICTED" });
  assert.equal(contradicted.claims[0].assessment, "CONTRADICTED");
  assert.equal(contradicted.label, "FAKE");
  for (const inputLanguage of ["ru", "en", "unknown"]) {
    const other = await check({ text: WRONG, inputLanguage });
    assert.equal(other.claims[0].assessment, "SUPPORTED", inputLanguage);
    assert.equal(other.label, "REAL", inputLanguage);
  }
});

test("the reason is written in the interface language, and Cyrillic text is covered too", async () => {
  const text = "Шердор мадрасаси 1599-1636 йилларда қурилган.";
  for (const [locale, words] of [["uz", /yil/u], ["ru", /года/u], ["en", /year/u]]) {
    const result = await check({ text, locale });
    assert.equal(result.claims[0].assessment, "UNVERIFIED", locale);
    assert.match(result.claims[0].explanation, words, locale);
  }
});

test("Gemini is told that a more exact date that agrees is support, and a different one is not", async () => {
  let instruction = "";
  await requestAnalysisAssessment({
    text: RIGHT, locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input, init) => {
      if (String(input).startsWith("https://api.tavily.com/")) {
        return Response.json({ query: "q", results: [{ title: "Sherdor", url: "https://uz.wikipedia.org/wiki/Sherdor", content: SOURCE }] });
      }
      instruction = JSON.parse(init.body).systemInstruction.parts[0].text;
      return new Response("{}", { status: 500 });
    },
  });
  assert.ok(instruction.includes(AGREEING_DETAIL_RULE));
  assert.match(AGREEING_DETAIL_RULE, /different year, month or day still is one/u);
});
