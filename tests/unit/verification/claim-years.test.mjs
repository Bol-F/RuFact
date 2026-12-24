import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { AGREEING_DETAIL_RULE } from "#src/modules/verification/application/judge-prompt.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const SOURCE = "Sherdor madrasasi 1619-1636 yillarda qurilgan. Uning me’mori Abduljabbor bo‘lgan.";
const WRONG = "Sherdor madrasasi 1599-1636 yillarda qurilgan.";
const RIGHT = "Sherdor madrasasi 1619-1636 yillarda qurilgan.";

/** One claim, judged by a stand-in for Gemini that quotes the source and says what it is told to. */
async function check({ text, inputLanguage = "uz", locale = "uz", assessment = "SUPPORTED", quote = "Sherdor madrasasi 1619-1636 yillarda qurilgan.",
  page = { title: "Sherdor", url: "https://uz.wikipedia.org/wiki/Sherdor", content: SOURCE }, extra = [] }) {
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
      ? Response.json({ query: "q", results: [page, ...extra] })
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

// News names the day and not the year. The page itself still says which year it is about.
const NEWS = "27-oktabrda Oliy Majlis Qonunchilik palatasiga saylov bo‘lib o‘tdi.";
const DATED = "O‘zbekistonda parlament saylovi 2024-yil 27-oktabrda bo‘lib o‘tdi.";
const newsCheck = (page = {}, extra = []) => check({ text: DATED, quote: NEWS, extra,
  page: { title: "Saylov", url: "https://kun.uz/news/saylov", content: `${NEWS} Natijalar e’lon qilindi.`, ...page } });

test("a year the quoted source names in its text, title or address confirms a claim, but not as the most certain kind", async () => {
  for (const [where, page] of [
    ["text", { content: `${NEWS} [...] Bu 2024-yilgi asosiy siyosiy voqea bo‘ldi.` }],
    ["title", { title: "2024-yilgi parlament saylovi" }],
    ["address", { url: "https://kun.uz/news/2024/10/28/saylov" }],
  ]) {
    const result = await newsCheck(page);
    assert.equal(result.claims[0].assessment, "SUPPORTED", where);
    assert.equal(result.label, "REAL", where);
    assert.equal(result.certainty, "medium", where);
  }
});

test("a year that the quoted source does not name still takes the confirmation away", async () => {
  const other = { title: "Boshqa sahifa", url: "https://gov.uz/oz/2024/reja", content: "2024-yil uchun reja tasdiqlandi va e’lon qilindi." };
  for (const [why, page, extra] of [
    ["no year anywhere", {}, []],
    ["another year", { url: "https://kun.uz/news/2020/01/05/saylov" }, []],
    ["part of a longer number", { url: "https://kun.uz/news/120245" }, []],
    ["only in a source that is not quoted", {}, [other]],
  ]) {
    const result = await newsCheck(page, extra);
    assert.equal(result.claims[0].assessment, "UNVERIFIED", why);
    assert.equal(result.label, "UNSURE", why);
    assert.match(result.claims[0].explanation, /2024/u, why);
  }
});

test("the year rule leaves other verdicts as they were and holds in every language", async () => {
  const contradicted = await check({ text: WRONG, assessment: "CONTRADICTED" });
  assert.equal(contradicted.claims[0].assessment, "CONTRADICTED");
  assert.equal(contradicted.label, "FAKE");
  // It used to be asked of Uzbek text only. One engine asks the same evidence of every language.
  for (const inputLanguage of ["ru", "en", "unknown"]) {
    const other = await check({ text: WRONG, inputLanguage });
    assert.equal(other.claims[0].assessment, "UNVERIFIED", inputLanguage);
    assert.equal(other.label, "UNSURE", inputLanguage);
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

test("a passage that names another year is not mended by the year in the page's address", async () => {
  const text = "Toshkentda metro bekati 2024-yil 5-sentabrda ochildi.";
  const page = (quote) => ({ title: "Metro", url: "https://kun.uz/news/2024/01/12/metro", content: `${quote} Bekat shahar markazida.` });
  const other = "Toshkentda metro bekati 2023-yil 5-sentabrda ochildi.";
  const result = await check({ text, quote: other, page: page(other) });
  assert.deepEqual([result.label, result.claims[0].assessment], ["UNSURE", "UNVERIFIED"]);
  assert.match(result.claims[0].explanation, /2024/u);
  // A passage without any year is still mended, as before.
  const silent = "Toshkentda metro bekati 5-sentabrda ochildi.";
  assert.equal((await check({ text, quote: silent, page: page(silent) })).label, "REAL");
});
