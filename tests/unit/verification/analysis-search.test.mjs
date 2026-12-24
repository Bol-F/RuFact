import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment, requestAnalysisEvidence } from "#src/modules/verification/server/check.ts";
import { BACKUP_GEMINI_MODEL, DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { requestGeminiAssessment } from "#src/modules/verification/infrastructure/gemini-judge.ts";
import { preferredTopicDomains } from "#src/modules/sources/domain/search-topic-policy.ts";
import { EXCLUDED_SOURCE_DOMAINS } from "#src/modules/sources/domain/excluded-sources.ts";
import { evidenceRoute, subjectScope } from "#src/modules/verification/application/evidence/route.ts";
import { UZBEK_PREFERRED_DOMAINS, UZBEK_SOURCE_GUIDANCE, WIDER_SOURCE_GUIDANCE } from "#src/modules/sources/domain/preferred-sources.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const KEY = "tvly-analysis-test-only-key";
const UZBEK_DOMAINS = ["president.uz", "gov.uz", "lex.uz", "kun.uz", "daryo.uz", "cbu.uz", "stat.uz"];
const WIDER_DOMAINS = [...UZBEK_DOMAINS, "un.org", "who.int", "worldbank.org", "reuters.com", "apnews.com", "bbc.com"];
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

test("the analyzer has one list of preferred Uzbek sites", () => {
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
    // Preferences exclude nothing: only the fixed list of pages that are never evidence.
    assert.deepEqual(body.exclude_domains, [...EXCLUDED_SOURCE_DOMAINS]);
    assert.equal(result.ok, true);
    // A source outside the preferred sites is kept as evidence.
    assert.deepEqual(result.evidence.sources.map(source => source.url), ["https://kun.uz/news/test", globalSource.url]);
  }
});

test("a claim about the wider world prefers the Uzbek and international sites in every language, a local one the Uzbek sites", async () => {
  for (const [text, locale, domains] of [
    ["Самарканд — столица Узбекистана.", "ru", UZBEK_DOMAINS], ["Samarkand is the capital of Uzbekistan.", "en", UZBEK_DOMAINS],
    ["JSST Xitoyda yangi virus haqida ogohlantirdi.", "uz", WIDER_DOMAINS], ["ЖССТ Хитойда янги вирус ҳақида огоҳлантирди.", "uz", WIDER_DOMAINS],
    ["ВОЗ предупредила о новом вирусе в Китае.", "ru", WIDER_DOMAINS], ["The WHO warned of a new virus in China.", "en", WIDER_DOMAINS],
  ]) {
    const { calls } = await captureSearch({ text, locale });
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.include_domains, domains, text);
    assert.equal(calls[0].body.include_domains_mode, "prefer", "Prefer, never restrict to these sites");
    assert.deepEqual(calls[0].body.exclude_domains, [...EXCLUDED_SOURCE_DOMAINS]);
    assert.equal(calls[0].body.language, locale);
  }
});

test("Uzbek preferences combine with a search topic without duplicate sites", async () => {
  const { calls } = await captureSearch({ text: "Bu qonun qabul qilinganmi?", locale: "uz", topic: "politics" });
  const domains = calls[0].body.include_domains;
  for (const expected of [...UZBEK_DOMAINS, "un.org"]) assert.ok(domains.includes(expected), expected);
  assert.equal(new Set(domains).size, domains.length);
  assert.deepEqual(domains, preferredTopicDomains("politics", WIDER_DOMAINS));
});

test("the subject decides the preference: the same claim goes the same way in both scripts and all three languages", async () => {
  for (const [scope, texts] of [
    ["local", ["Toshkent metrosi 1977-yilda ochilgan.", "Тошкент метроси 1977 йилда очилган.", "Ташкентское метро открылось в 1977 году.", "The Tashkent metro opened in 1977."]],
    ["local", ["O‘zbekistonda ikki davlat tili bor.", "Ўзбекистонда икки давлат тили бор.", "В Узбекистане два государственных языка.", "Uzbekistan has two state languages."]],
    ["local", ["Yo‘l haqi 3000 so‘m bo‘ldi.", "Йўл ҳақи 3000 сўм бўлди.", "Проезд подорожал до 3000 сумов.", "The fare is now 3000 soums."]],
    ["wider", ["O‘zbekiston va Xitoy shartnoma imzoladi.", "Ўзбекистон ва Хитой шартнома имзолади.", "Узбекистан и Китай подписали договор.", "Uzbekistan and China signed a treaty."]],
    ["wider", ["Suv 100 darajada qaynaydi.", "Сув 100 даражада қайнайди.", "Вода кипит при 100 градусах.", "Water boils at 100 degrees."]],
  ]) for (const text of texts) assert.equal(subjectScope(text, "2026-12-22"), scope, text);
  assert.deepEqual(evidenceRoute("Toshkent metrosi 1977-yilda ochilgan.", "2026-12-22").preferredDomains, UZBEK_PREFERRED_DOMAINS);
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

test("one analyzer check searches in the text's language and tells the model how the search was ranked", async () => {
  const cases = [
    // [text, interface locale, detected language, Uzbek preference expected]
    ["Samarqand O‘zbekistonning poytaxti.", "ru", "uz", true],
    ["Самарқанд Ўзбекистоннинг пойтахти.", "en", "uz", true],
    ["Самарканд — столица Узбекистана.", "uz", "ru", true],
    ["Samarkand is the capital of Uzbekistan.", "uz", "en", true],
    ["Kanberra Avstraliyaning poytaxti.", "uz", "uz", false],
    ["Канберра — столица Австралии.", "uz", "ru", false],
    ["Canberra is the capital of Australia.", "uz", "en", false],
    ["2026", "uz", "unknown", false],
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
    assert.deepEqual(searchBody.include_domains, expected ? UZBEK_DOMAINS : WIDER_DOMAINS, label);
    assert.equal(instruction.includes(UZBEK_SOURCE_GUIDANCE), expected, label);
    assert.equal(instruction.includes(WIDER_SOURCE_GUIDANCE), !expected, label);
  }
});

test("the model gets what the search left of the budget, within fixed bounds", async () => {
  const { geminiTimeoutFor } = await import("#src/modules/verification/application/check-engine.ts");
  assert.equal(geminiTimeoutFor(0), 24_000);
  assert.equal(geminiTimeoutFor(2_000), 24_000);
  assert.equal(geminiTimeoutFor(5_000), 21_000);
  assert.equal(geminiTimeoutFor(8_000), 18_000);
  assert.equal(geminiTimeoutFor(60_000), 8_000);
  assert.equal(geminiTimeoutFor(Number.NaN), 24_000);
  assert.equal(geminiTimeoutFor(-5), 24_000);
});

test("counters carry stage, outcome and duration only, and never change or delay an answer", async () => {
  const { telemetryFields, durationBucket } = await import("#src/modules/verification/application/counters.ts");
  const secret = "SECRET-WORD-IN-USER-TEXT-9931";
  const seen = [];
  const run = (record) => requestAnalysisAssessment({
    text: `${secret} Samarqand O‘zbekistonning poytaxti.`, locale: "uz", inputLanguage: "uz", tavilyApiKey: KEY,
    geminiApiKey: "gemini-test-only-key", model: DEFAULT_GEMINI_MODEL, record,
    fetchImpl: async (input) => String(input).startsWith("https://api.tavily.com/")
      ? Response.json({ query: "q", results: [globalSource] })
      : new Response("{}", { status: 500 }),
  });
  const plain = await run(() => undefined);
  const counted = await run((...args) => seen.push(args));
  const throwing = await run(() => { throw new Error("redis down"); });
  assert.deepEqual(counted, plain);
  assert.deepEqual(throwing, plain);
  assert.deepEqual(seen.map(([stage, outcome]) => [stage, outcome]), [["search", "ok"], ["gemini", "upstream-error"]]);
  assert.equal(JSON.stringify(seen).includes(secret), false);
  const fields = telemetryFields("gemini", "timeout", 15_001).increments;
  assert.deepEqual(Object.keys(fields).sort(), ["gemini:timeout:lt20s", "gemini:timeout:ms", "gemini:timeout:n"]);
  assert.equal(Object.keys(telemetryFields("gemini", "Bad Label/http://x", 5)).length, 1);
  assert.ok(Object.keys(telemetryFields("gemini", "Bad Label/http://x", 5).increments).every((k) => k.startsWith("gemini:other:")));
  assert.equal(durationBucket(2_999), "lt3s");
  assert.equal(durationBucket(25_000), "gte25s");
});

test("the default model's thinking level is pinned and other models keep their default", async () => {
  const { requestGeminiAssessment } = await import("#src/modules/verification/infrastructure/gemini-judge.ts");
  const configs = [];
  const fetchImpl = async (_url, init) => { configs.push(JSON.parse(init.body).generationConfig); return new Response("{}", { status: 500 }); };
  const evidence = { query: "q", sources: [{ id: "source-1", ...globalSource }] };
  const base = { text: "Samarqand O‘zbekistonning poytaxti.", locale: "uz", apiKey: "gemini-test-only-key", evidence, fetchImpl };
  await requestGeminiAssessment({ ...base, model: DEFAULT_GEMINI_MODEL });
  await requestGeminiAssessment({ ...base, model: "gemini-3.8-flash" });
  assert.deepEqual(configs[0].thinkingConfig, { thinkingLevel: "minimal" });
  assert.equal("thinkingConfig" in configs[1], false);
});

test("a broken model reply is retried exactly once and the second answer is used", async () => {
  let calls = 0;
  const seen = [];
  const reply = await requestAnalysisAssessment({
    text: "Water boils at 100 degrees", locale: "en", inputLanguage: "en", tavilyApiKey: "tvly-test-only", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: (stage, outcome) => seen.push([stage, outcome]),
    fetchImpl: async url => {
      if (String(url).includes("tavily")) return new Response(JSON.stringify({ query: "q", results: [{ title: "t", url: "https://example.org/a", content: "c" }] }));
      calls += 1;
      return new Response("not json", { status: 200 });
    },
  });
  assert.equal(calls, 2);
  assert.equal(reply.reason, "invalid-response");
  assert.deepEqual(seen.map(([stage, outcome]) => [stage, outcome]), [["search", "ok"], ["gemini", "invalid-response"]]);
});

test("a quota refusal is not retried", async () => {
  let calls = 0;
  await requestAnalysisAssessment({
    text: "Water boils at 100 degrees", locale: "en", inputLanguage: "en", tavilyApiKey: "tvly-test-only", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {},
    fetchImpl: async url => {
      if (String(url).includes("tavily")) return new Response(JSON.stringify({ query: "q", results: [{ title: "t", url: "https://example.org/a", content: "c" }] }));
      calls += 1;
      return new Response("{}", { status: 429 });
    },
  });
  assert.equal(calls, 1);
});

/** One check whose main and backup models answer with the given HTTP statuses; returns which models were asked. */
async function askedModels({ main, backup = 200, backupModel = BACKUP_GEMINI_MODEL, mainBody = "{}" }) {
  const asked = [];
  const seen = [];
  const quote = "Water boils at 100 degrees";
  const answer = Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
    label: "UNSURE", certainty: "low", coverage: "complete", explanation: "The evidence does not establish the claim.", warningSigns: [],
    claims: [{ quote, kind: "FACTUAL", assessment: "UNVERIFIED", explanation: "The source does not resolve it.", evidence: [], correction: null }],
  }) }] } }] });
  const reply = await requestAnalysisAssessment({
    text: quote, locale: "en", inputLanguage: "en", tavilyApiKey: KEY, geminiApiKey: "gemini-test-only-key", model: DEFAULT_GEMINI_MODEL,
    ...(backupModel ? { backupModel } : {}), record: (stage, outcome) => seen.push(`${stage}:${outcome}`),
    fetchImpl: async url => {
      if (String(url).includes("tavily")) return Response.json({ query: "q", results: [globalSource] });
      const model = /models\/([^:]+):/u.exec(String(url))[1];
      asked.push(model);
      if (model === BACKUP_GEMINI_MODEL) return backup === 200 ? answer.clone() : new Response("{}", { status: backup });
      return new Response(mainBody, { status: main });
    },
  });
  return { asked, reply, gemini: seen.at(-1) };
}

test("a used-up limit or a model that is down is answered once by the backup model, and the counter says so", async () => {
  for (const main of [429, 503]) {
    const { asked, reply, gemini } = await askedModels({ main });
    assert.deepEqual(asked, [DEFAULT_GEMINI_MODEL, BACKUP_GEMINI_MODEL]);
    assert.equal(reply.status, "complete");
    assert.equal(reply.model, BACKUP_GEMINI_MODEL, "The result names the model that really answered");
    assert.equal(gemini, "gemini:backup-ok");
  }
  const both = await askedModels({ main: 429, backup: 429 });
  assert.equal(both.asked.length, 2, "Never more than two model requests for one check");
  assert.equal(both.reply.reason, "rate-limited");
  assert.equal(both.gemini, "gemini:backup-rate-limited");
});

test("a broken reply stays with the main model, and a model is never its own backup", async () => {
  assert.deepEqual((await askedModels({ main: 200, mainBody: "not json" })).asked, [DEFAULT_GEMINI_MODEL, DEFAULT_GEMINI_MODEL]);
  assert.deepEqual((await askedModels({ main: 429, backupModel: DEFAULT_GEMINI_MODEL })).asked, [DEFAULT_GEMINI_MODEL]);
  assert.deepEqual((await askedModels({ main: 429, backupModel: null })).asked, [DEFAULT_GEMINI_MODEL]);
});
