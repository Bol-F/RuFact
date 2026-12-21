import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment, withReferencePages } from "../lib/server/analysis-search.ts";
import { DEFAULT_GEMINI_MODEL, REFERENCE_PAGES_RULE } from "../lib/server/gemini-review-core.ts";
import { referenceQuery, requestReferencePages } from "../lib/server/wikipedia-search.ts";

// Deterministic fixtures only: fetch is replaced, so neither Wikipedia nor any provider is contacted.
const EXTRACT = "Udoytepa, Odeytepa — qad. shahar xarobasi. Amudaryo boʻyidagi Forob temir yoʻl stansiyasidan 30 km shimolida joylashgan.";
const wiki = (pages) => Response.json({ query: { pages } });

test("the search words are the longer words and the years, in Latin, joined with OR", () => {
  assert.equal(referenceQuery("Udoytepa — Forob temir yo'l stansiyasidan 30 km shimolida joylashgan."),
    "Udoytepa OR Forob OR temir OR yoʻl OR stansiyasidan OR shimolida OR joylashgan");
  assert.equal(referenceQuery("Amir Temur 1336-yilda tug‘ilgan"), "Amir OR Temur OR 1336 OR yilda OR tugʻilgan");
  // Cyrillic text is searched in Latin, as the encyclopedia is written.
  assert.match(referenceQuery("Амир Темур 1336 йилда туғилган"), /^Amir OR Temur OR 1336 OR yilda OR tug.ilgan$/u);
  assert.equal(referenceQuery("a b 12 !!"), "");
  assert.equal(referenceQuery("so'z ".repeat(40) + Array.from({ length: 30 }, (_, i) => `uzunsoz${i}`).join(" ")).split(" OR ").length, 12);
});

test("pages come back in rank order, cut to size, with an address built from the title", async () => {
  let asked;
  const pages = await requestReferencePages({
    text: "Udoytepa Forob stansiyasidan 30 km shimolida joylashgan.",
    fetchImpl: async (input, init) => {
      asked = { url: new URL(String(input)), init };
      return wiki([
        { index: 2, title: "Forob", extract: "Forob — Toshkentning shimoli-gʻarbidagi qadimiy voha va shahar. ".repeat(40) },
        { index: 1, title: "Udoytepa", extract: EXTRACT, fullurl: "https://evil.example/x" },
        { index: 3, title: "Uchinchi", extract: EXTRACT },
        { index: 4, title: "Qisqa", extract: "Juda qisqa." },
      ]);
    },
  });
  assert.equal(asked.url.origin + asked.url.pathname, "https://uz.wikipedia.org/w/api.php");
  assert.equal(asked.url.searchParams.get("gsrsearch"), "Udoytepa OR Forob OR stansiyasidan OR shimolida OR joylashgan");
  assert.equal(asked.init.credentials, "omit");
  assert.equal(asked.init.redirect, "error");
  assert.deepEqual(pages.map(page => page.title), ["Udoytepa — Vikipediya", "Forob — Vikipediya"]);
  assert.equal(pages[0].url, "https://uz.wikipedia.org/wiki/Udoytepa");
  assert.equal(pages[0].content, EXTRACT);
  assert.equal(pages[1].content.length, 1500);
});

test("any failure gives no pages and never throws", async () => {
  const text = "Udoytepa Forob stansiyasidan shimolida joylashgan.";
  for (const fetchImpl of [
    async () => new Response("no", { status: 500 }),
    async () => new Response("not json"),
    async () => Response.json({ query: { pages: "x" } }),
    async () => Response.json({ batchcomplete: true }),
    async () => new Response("x".repeat(70_000)),
    async () => { throw new Error("network"); },
  ]) assert.deepEqual(await requestReferencePages({ text, fetchImpl }), []);
  let called = false;
  assert.deepEqual(await requestReferencePages({ text: "!!", fetchImpl: async () => { called = true; return wiki([]); } }), []);
  assert.equal(called, false);
});

test("reference pages follow the search results, at most two, and never repeat a result", () => {
  const evidence = { query: "q", sources: [
    { id: "source-1", title: "A", url: "https://gov.uz/a", content: "a".repeat(20) },
    { id: "source-2", title: "Udoytepa", url: "https://uz.wikipedia.org/wiki/Udoytepa", content: "b".repeat(20) },
  ] };
  const page = (name) => ({ title: `${name} — Vikipediya`, url: `https://uz.wikipedia.org/wiki/${encodeURIComponent(name)}`, content: `${name} haqida maqola matni.` });
  const merged = withReferencePages(evidence, [page("Udoytepa"), page("Forob"), page("Oʻzbekiston"), page("Toʻrtinchi")]);
  assert.deepEqual(merged.sources.map(source => source.id), ["source-1", "source-2", "source-3", "source-4"]);
  assert.deepEqual(merged.sources.slice(2).map(source => source.title), ["Forob — Vikipediya", "Oʻzbekiston — Vikipediya"]);
  assert.equal(merged.query, "q");
  assert.equal(evidence.sources.length, 2);
  assert.deepEqual(withReferencePages(evidence, []), evidence);
});

const TEXT = "Udoytepa — Amudaryo boʻyidagi Forob temir yoʻl stansiyasidan 30 km shimolida joylashgan.";
const reply = (sourceId) => ({
  label: "REAL", certainty: "high", coverage: "complete", explanation: "Ensiklopediya maqolasi buni tasdiqlaydi.", warningSigns: [],
  claims: [{ quote: TEXT, kind: "FACTUAL", assessment: "SUPPORTED", explanation: "Ensiklopediya maqolasi buni tasdiqlaydi.",
    evidence: [{ sourceId, quote: "Amudaryo boʻyidagi Forob temir yoʻl stansiyasidan 30 km shimolida joylashgan." }], correction: null }],
});
async function check({ inputLanguage = "uz", lookup = true, sourceId = "source-2", pages = [{ index: 1, title: "Udoytepa", extract: EXTRACT }] } = {}) {
  const seen = { wikipedia: 0, instruction: "", sources: "" };
  const result = await requestAnalysisAssessment({
    text: TEXT, locale: "uz", inputLanguage, tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {}, ...(lookup ? { referenceLookup: requestReferencePages } : {}),
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://api.tavily.com/")) return Response.json({ query: "q", results: [{ title: "Yangilik", url: "https://kun.uz/news/1", content: "Bu xabar boshqa mavzu haqida yozilgan." }] });
      if (url.startsWith("https://uz.wikipedia.org/")) { seen.wikipedia++; return wiki(pages); }
      const body = JSON.parse(init.body);
      seen.instruction = body.systemInstruction.parts[0].text;
      seen.sources = JSON.stringify(body.contents);
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply(sourceId)) }] } }] });
    },
  });
  return { result, seen };
}

test("an Uzbek claim the web search missed is confirmed from the encyclopedia page, which is listed as a source", async () => {
  const { result, seen } = await check();
  assert.equal(seen.wikipedia, 1);
  assert.ok(seen.instruction.includes(REFERENCE_PAGES_RULE));
  assert.ok(seen.sources.includes("Udoytepa — Vikipediya"));
  assert.equal(result.label, "REAL");
  assert.deepEqual(result.sources.map(source => source.url), ["https://kun.uz/news/1", "https://uz.wikipedia.org/wiki/Udoytepa"]);
  assert.equal(result.claims[0].evidence[0].sourceId, "source-2");
});

test("the encyclopedia is asked only for Uzbek text, only when the lookup is given, and its failure changes nothing", async () => {
  for (const options of [{ inputLanguage: "ru" }, { inputLanguage: "en" }, { lookup: false }]) {
    const { result, seen } = await check({ ...options, sourceId: "source-1" });
    assert.equal(seen.wikipedia, 0);
    assert.ok(!seen.instruction.includes(REFERENCE_PAGES_RULE));
    // The model's quotation is not in the only source, so nothing is confirmed.
    assert.equal(result.status, "unavailable");
  }
  const none = await check({ pages: [], sourceId: "source-1" });
  assert.equal(none.seen.wikipedia, 1);
  assert.ok(!none.seen.instruction.includes(REFERENCE_PAGES_RULE));
  assert.equal(none.result.status, "unavailable");
});
