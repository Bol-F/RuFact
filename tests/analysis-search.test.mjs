import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisEvidence } from "../lib/server/analysis-search.ts";
import { requestChatEvidence } from "../lib/server/chat-search.ts";
import { DEFAULT_GEMINI_MODEL, requestGeminiAssessment } from "../lib/server/gemini-review-core.ts";
import { preferredTopicDomains } from "../lib/server/search-topic-policy.ts";
import { prefersUzbekSources, UZBEK_PREFERRED_DOMAINS, UZBEK_SOURCE_GUIDANCE } from "../lib/server/uzbek-sources.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const KEY = "tvly-analysis-test-only-key";
const UZBEK_DOMAINS = ["president.uz", "gov.uz", "lex.uz", "kun.uz", "daryo.uz"];
const globalSource = {
  title: "International source returned by search",
  url: "https://www.who.int/news-room/fact-sheets",
  content: "A relevant international source snippet for the claim.",
};

async function captureSearch(request) {
  const calls = [];
  const result = await requestAnalysisEvidence({
    apiKey: KEY,
    ...request,
    fetchImpl: async (input, init) => {
      calls.push({ input: String(input), body: JSON.parse(init.body) });
      return Response.json({ query: request.text, results: [
        { title: "Local news", url: "https://kun.uz/news/test", content: "Local reporting snippet about the claim." },
        globalSource,
      ] });
    },
  });
  return { calls, result };
}

test("the analyzer and the chat share one list of preferred Uzbek sites", () => {
  assert.deepEqual([...UZBEK_PREFERRED_DOMAINS], UZBEK_DOMAINS);
});

test("an Uzbek text, Latin or Cyrillic, prefers Uzbek sites in one search that still covers the wider web", async () => {
  for (const text of ["Samarqand O‘zbekistonning poytaxti.", "Самарқанд Ўзбекистоннинг пойтахти."]) {
    const { calls, result } = await captureSearch({ text, locale: "uz" });
    assert.equal(calls.length, 1, "A preference must not fan out into per-site searches");
    assert.equal(calls[0].input, "https://api.tavily.com/search");
    const body = calls[0].body;
    assert.equal(body.query, text, "Keep the user's script and wording intact");
    assert.deepEqual(body.include_domains, UZBEK_DOMAINS);
    assert.equal(body.include_domains_mode, "prefer", "Prefer, never restrict to these sites");
    assert.equal(body.language, "uz");
    assert.equal(body.filter_by_language, false);
    assert.equal(body.topic, "general");
    assert.equal("country" in body, false);
    assert.equal("exclude_domains" in body, false);
    assert.equal(result.ok, true);
    // A source outside the preferred sites is kept as evidence.
    assert.deepEqual(result.evidence.sources.map(source => source.url), ["https://kun.uz/news/test", globalSource.url]);
  }
});

test("Russian and English texts keep the unrestricted analyzer search", async () => {
  for (const [text, locale] of [["Самарканд — столица Узбекистана.", "ru"], ["Samarkand is the capital of Uzbekistan.", "en"]]) {
    const { calls } = await captureSearch({ text, locale });
    assert.equal(calls.length, 1);
    assert.equal("include_domains" in calls[0].body, false);
    assert.equal("include_domains_mode" in calls[0].body, false);
    assert.equal(calls[0].body.language, locale);
  }
});

test("Uzbek preferences combine with a search topic without duplicate sites", async () => {
  const { calls } = await captureSearch({ text: "Bu qonun qabul qilinganmi?", locale: "uz", topic: "politics" });
  const domains = calls[0].body.include_domains;
  for (const expected of [...UZBEK_DOMAINS, "un.org"]) assert.ok(domains.includes(expected), expected);
  assert.equal(new Set(domains).size, domains.length);
  assert.deepEqual(domains, preferredTopicDomains("politics", UZBEK_DOMAINS));
});

test("the search language decides the preference; an unspecified one falls back to Uzbek like the chat", async () => {
  assert.equal(prefersUzbekSources("uz"), true);
  assert.equal(prefersUzbekSources(undefined), true);
  assert.equal(prefersUzbekSources("ru"), false);
  assert.equal(prefersUzbekSources("en"), false);
  const chatCalls = [];
  await requestChatEvidence({ text: "Savol?", locale: "uz", apiKey: KEY, fetchImpl: async (_url, init) => {
    chatCalls.push(JSON.parse(init.body));
    return Response.json({ query: "Savol?", results: [globalSource] });
  } });
  assert.deepEqual(chatCalls[0].include_domains, UZBEK_DOMAINS);
});

test("the fact-checking model is told the ranking is a preference, never proof, only when it was applied", async () => {
  const instructions = [];
  const fetchImpl = async (_url, init) => {
    instructions.push(JSON.parse(init.body).systemInstruction.parts[0].text);
    return new Response("{}", { status: 500 });
  };
  const evidence = { query: "q", sources: [{ id: "source-1", ...globalSource }] };
  const base = { text: "Samarqand O‘zbekistonning poytaxti.", locale: "uz", apiKey: "gemini-test-only-key", model: DEFAULT_GEMINI_MODEL, evidence, fetchImpl };
  await requestGeminiAssessment({ ...base, uzbekSources: true });
  await requestGeminiAssessment(base);
  assert.ok(instructions[0].includes(UZBEK_SOURCE_GUIDANCE));
  assert.match(UZBEK_SOURCE_GUIDANCE, /not proof of truth/u);
  assert.match(UZBEK_SOURCE_GUIDANCE, /must not override better, more recent or independent evidence/u);
  assert.equal(instructions[1].includes(UZBEK_SOURCE_GUIDANCE), false);
});

test("one analyzer check uses the text's language for both the search and the model's guidance", async () => {
  const { requestAnalysisAssessment } = await import("../lib/server/analysis-search.ts");
  const cases = [
    // [text, interface locale, detected language, Uzbek preference expected]
    ["Samarqand O‘zbekistonning poytaxti.", "ru", "uz", true],
    ["Самарқанд Ўзбекистоннинг пойтахти.", "en", "uz", true],
    ["Самарканд — столица Узбекистана.", "uz", "ru", false],
    ["Samarkand is the capital of Uzbekistan.", "uz", "en", false],
    ["2026", "uz", "unknown", true],
    ["2026", "en", "unknown", false],
  ];
  for (const [text, locale, inputLanguage, expected] of cases) {
    let searchBody;
    let instruction;
    await requestAnalysisAssessment({
      text, locale, inputLanguage, tavilyApiKey: KEY, geminiApiKey: "gemini-test-only-key", model: DEFAULT_GEMINI_MODEL,
      fetchImpl: async (input, init) => {
        const body = JSON.parse(init.body);
        if (String(input).startsWith("https://api.tavily.com/")) {
          searchBody = body;
          return Response.json({ query: text, results: [globalSource] });
        }
        instruction = body.systemInstruction.parts[0].text;
        return new Response("{}", { status: 500 });
      },
    });
    const label = `${text} (${locale}, ${inputLanguage})`;
    assert.equal(searchBody.language, inputLanguage === "unknown" ? locale : inputLanguage, label);
    assert.equal("include_domains" in searchBody, expected, label);
    if (expected) assert.deepEqual(searchBody.include_domains, UZBEK_DOMAINS, label);
    assert.equal(instruction.includes(UZBEK_SOURCE_GUIDANCE), expected, label);
  }
});
