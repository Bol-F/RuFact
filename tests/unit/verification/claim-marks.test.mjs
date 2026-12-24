import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { claimsCoverShortText, restoreClaimQuote } from "#src/modules/verification/domain/claim-text.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { LENGTH_LIMITS_RULE } from "#src/modules/verification/application/judge-prompt.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.

test("an apostrophe, quote mark or dash typed another way still finds the same words", () => {
  const typed = "O'zbekiston poytaxti - Toshkent, \"Sharq\" emas.";
  for (const quote of [
    "Oʻzbekiston poytaxti - Toshkent", "O‘zbekiston poytaxti – Toshkent", "O’zbekiston poytaxti — Toshkent",
    "«Sharq» emas", "“Sharq” emas",
  ]) {
    const found = restoreClaimQuote(quote, typed);
    assert.ok(found && typed.includes(found), quote);
  }
  // What is published is always the text as it was typed, never the model's spelling.
  assert.equal(restoreClaimQuote("Oʻzbekiston poytaxti — Toshkent, «Sharq» emas.", typed, true), typed);
  assert.equal(restoreClaimQuote("O'zbekiston", "Bugun Oʻzbekiston bayrami."), "Oʻzbekiston");
  assert.equal(restoreClaimQuote("harorat -5 daraja", "Bugun harorat −5 daraja bo‘ldi."), "harorat −5 daraja");
});

test("a mark is never dropped or added, and letters, digits, commas and points are never folded", () => {
  assert.equal(restoreClaimQuote("harorat 5 daraja", "harorat -5 daraja", true), null);
  assert.equal(restoreClaimQuote("harorat -5 daraja", "harorat 5 daraja", true), null);
  assert.equal(restoreClaimQuote("ot yoqildi", "o't yoqildi", true), null);
  assert.equal(restoreClaimQuote("Ozbekiston", "O'zbekiston poytaxti"), null);
  assert.equal(restoreClaimQuote("narx 2,5 foiz", "narx 2.5 foiz", true), null);
  assert.equal(restoreClaimQuote("toshkent shahri", "Toshkent shahri", true), null);
  assert.equal(restoreClaimQuote("Ещё один", "Еще один", true), null);
  assert.equal(restoreClaimQuote("Toshkent...", "Toshkent…", true), null);
  // Coverage still needs the apostrophe and the sign themselves to be quoted.
  assert.equal(claimsCoverShortText(["O", "zbekiston", "Toshkent"], "O'zbekiston; Toshkent"), false);
  assert.equal(claimsCoverShortText(["5 daraja", "10 daraja"], "-5 daraja; 10 daraja"), false);
  assert.equal(claimsCoverShortText(["Oʻzbekiston", "Toshkent"], "O'zbekiston; Toshkent"), true);
});

test("an Uzbek check is not lost when Gemini writes apostrophes another way", async () => {
  const text = "O'zbekiston 1991-yil 31-avgustda mustaqillikni e'lon qilgan.";
  const source = "1991-yil 31-avgust kuni O‘zbekiston Respublikasining davlat mustaqilligi e’lon qilindi.";
  const reply = {
    label: "REAL", certainty: "high", coverage: "complete", explanation: "Manbalar buni to‘liq tasdiqlaydi.", warningSigns: [],
    claims: [{ quote: "Oʻzbekiston 1991-yil 31-avgustda mustaqillikni eʼlon qilgan.", kind: "FACTUAL", assessment: "SUPPORTED",
      explanation: "Manbalar buni to‘liq tasdiqlaydi.",
      evidence: [{ sourceId: "source-1", quote: "1991-yil 31-avgust kuni O'zbekiston Respublikasining davlat mustaqilligi e'lon qilindi." }], correction: null }],
  };
  const result = await requestAnalysisAssessment({
    text, locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input) => String(input).startsWith("https://api.tavily.com/")
      ? Response.json({ query: "q", results: [{ title: "Mustaqillik", url: "https://gov.uz/uz/news/mustaqillik", content: source }] })
      : Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] }),
  });
  assert.equal(result.status, "complete");
  assert.equal(result.label, "REAL");
  // The reader sees their own text and the source's own words.
  assert.equal(result.claims[0].quote, text);
  assert.equal(result.claims[0].evidence[0].quote, source);
});

test("the model is told its length limits, and one over-long warning sign does not cost the check", async () => {
  const text = "Toshkent O'zbekiston poytaxti.";
  const source = "Toshkent — O‘zbekiston Respublikasining poytaxti.";
  let instruction = "";
  const reply = {
    label: "REAL", certainty: "high", coverage: "complete", explanation: "Manbalar buni to‘liq tasdiqlaydi.",
    warningSigns: ["Rasmiy manba.", "x".repeat(221), "  "],
    claims: [{ quote: text, kind: "FACTUAL", assessment: "SUPPORTED", explanation: "Manbalar buni to‘liq tasdiqlaydi.",
      evidence: [{ sourceId: "source-1", quote: source }], correction: null }],
  };
  const result = await requestAnalysisAssessment({
    text, locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async (input, init) => {
      if (String(input).startsWith("https://api.tavily.com/")) {
        return Response.json({ query: "q", results: [{ title: "Toshkent", url: "https://gov.uz/uz/pages/toshkent", content: source }] });
      }
      instruction = JSON.parse(init.body).systemInstruction.parts[0].text;
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] });
    },
  });
  assert.ok(instruction.includes(LENGTH_LIMITS_RULE));
  assert.match(LENGTH_LIMITS_RULE, /1200 characters.*up to 500.*up to 220.*up to 320.*10 to 360/u);
  assert.equal(result.status, "complete");
  assert.deepEqual(result.warningSigns, ["Rasmiy manba."]);
});
