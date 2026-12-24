import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { getPublicVerdict } from "#src/modules/verification/domain/analysis.ts";
import { resolveAnalysis } from "#src/modules/verification/application/resolve-analysis.ts";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { rateLimitChatRequest, rateLimitInternetRequest, rateLimitTelegramChat, reserveMonthlyCredit, reserveSecondSearch } from "#src/platform/rate-limit.ts";
import { SECOND_JUDGE_MODEL } from "#src/modules/verification/infrastructure/second-judge.ts";
import { languageLabel } from "#src/modules/verification/application/counters.ts";
import { telemetryBatch } from "#src/modules/verification/infrastructure/telemetry.ts";

// Deterministic fixtures only: fetch is replaced and the clock is moved by hand, so nothing is contacted or waited for.
const CLAIMS = ["Carlsen won the Tashkent tournament in 2026.", "The tournament was held in Samarkand."];
const PASSAGE = "Abdusattorov won the London tournament in 2026.";
const source = { title: "Chess news", url: "https://example.org/chess", content: `${PASSAGE} It was his second title.` };
const claim = (quote, assessment) => ({ quote, kind: "FACTUAL", assessment, explanation: "The source names another winner.",
  evidence: [{ sourceId: "source-1", quote: PASSAGE }], correction: null });
const answer = (claims) => Response.json({
  candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ label: claims.some(c => c.assessment === "CONTRADICTED") ? "FAKE" : "REAL",
    certainty: "high", coverage: "complete", explanation: "The source names another winner.", warningSigns: [], claims }) }] } }],
  usageMetadata: { promptTokenCount: 3_000, candidatesTokenCount: 300, thoughtsTokenCount: 20 },
});

/** A check against stand-in providers. `searchMs` and `judgeMs` are how far each answer moves the clock. */
async function check(t, { text = CLAIMS[0], claims = [claim(CLAIMS[0], "SUPPORTED")], judge, searchMs = 0, judgeMs = 0, deadlineIn, shares, ...options } = {}) {
  let now = 1_000;
  t.mock.method(performance, "now", () => now);
  const asked = { search: 0, judge: 0, second: [] };
  const batch = telemetryBatch(async (increments) => { batch.saved = increments; });
  const result = await requestAnalysisAssessment({
    text, locale: "en", inputLanguage: "en", tavilyApiKey: "tvly-test-only", geminiApiKey: "gemini-test-only", model: DEFAULT_GEMINI_MODEL,
    record: batch.record, count: batch.count, ...(deadlineIn === undefined ? {} : { deadlineAt: now + deadlineIn }), ...options,
    fetchImpl: async (url, init) => {
      if (String(url).includes("tavily")) { asked.search += 1; now += searchMs; return Response.json({ query: "q", results: [source] }); }
      if (String(url).endsWith("/decisions")) {
        const body = JSON.parse(init.body);
        asked.second.push(body);
        return Response.json({ answers: Object.fromEntries(Object.keys(body.questions).map((key, index) => [key, { probabilities: { contradict: shares[index] } }])) });
      }
      asked.judge += 1; now += judgeMs;
      return judge ? judge() : answer(claims);
    },
  });
  t.mock.restoreAll();
  await batch.flush();
  return { result, asked, saved: batch.saved };
}

test("a check that starts too late spends nothing and says that time ran out", async (t) => {
  let reserved = 0;
  const { result, asked } = await check(t, { deadlineIn: 5_000, reserveCredit: async () => { reserved += 1; return "ok"; } });
  assert.deepEqual(result, { status: "unavailable", provider: "gemini", reason: "timeout" });
  assert.deepEqual([asked.search, asked.judge, reserved], [0, 0, 0]);
});

test("time lost before the search shortens the check instead of pushing it past the deadline", async (t) => {
  // The search ends 2 s before the deadline: no model can answer in that, so none is asked.
  const late = await check(t, { deadlineIn: 9_000, searchMs: 7_000 });
  assert.equal(late.result.reason, "timeout");
  assert.equal(late.asked.judge, 0);
  // A broken answer is asked again only while a whole answer still fits before the deadline.
  const broken = () => new Response("not json", { status: 200 });
  assert.equal((await check(t, { deadlineIn: 20_000, judgeMs: 5_000, judge: broken })).asked.judge, 2);
  assert.equal((await check(t, { deadlineIn: 12_000, judgeMs: 5_000, judge: broken })).asked.judge, 1);
  // The same for the second look: without time for it the verdict stands.
  const lied = { claims: [claim(CLAIMS[0], "CONTRADICTED")], secondJudge: true, shares: [0] };
  assert.equal((await check(t, { ...lied, deadlineIn: 20_000, judgeMs: 5_000 })).result.label, "UNSURE");
  const noTime = await check(t, { ...lied, deadlineIn: 9_000, judgeMs: 8_500 });
  assert.deepEqual([noTime.result.label, noTime.asked.second.length], ["FAKE", 0]);
});

test("no search is made without a reserved credit, and an outage is not called a used-up limit", async (t) => {
  for (const [reserveCredit, reason] of [
    [async () => "used-up", "search-rate-limited"], [async () => "unavailable", "search-error"], [async () => { throw new Error("redis"); }, "search-error"],
  ]) {
    const { result, asked } = await check(t, { reserveCredit });
    assert.equal(result.reason, reason);
    assert.equal(asked.search, 0);
  }
  let reserved = 0;
  const { result } = await check(t, { reserveCredit: async () => { reserved += 1; return "ok"; } });
  assert.deepEqual([result.label, reserved], ["REAL", 1]);
});

const ENGLISH = "The capital of France is Paris and it is a large city.";
const complete = { status: "complete", provider: "gemini", label: "REAL" };
const mlAnswer = { ok: true, payload: { label: "FAKE", confidence: 0.9, signals: [], evidence: [], meta: { engine: "ml", engineVersion: "1", language: "en" } } };
const route = (requestMl, getAssessment) => resolveAnalysis({ text: ENGLISH, locale: "en", useGemini: true, mlConfigured: true }, { requestMl, getAssessment });

test("the statistical model is never asked beside a source check, whether that check finishes or fails", async () => {
  let asked = 0;
  const ml = async () => { asked += 1; return mlAnswer; };
  const finished = await route(ml, async () => complete);
  assert.deepEqual([finished.geminiReview.status, finished.geminiReview.agreesWithPrimary, finished.meta.externalSourcesChecked], ["complete", null, true]);
  const failed = await route(ml, async () => ({ status: "unavailable", provider: "gemini", reason: "timeout" }));
  const broken = await route(ml, async () => { throw new Error("down"); });
  assert.deepEqual([failed.geminiReview.reason, broken.geminiReview.reason], ["timeout", "upstream-error"]);
  for (const result of [finished, failed, broken]) {
    assert.deepEqual([result.label, result.confidence, result.meta.engine], ["UNSURE", 0, "unavailable"]);
  }
  assert.equal(getPublicVerdict(failed).basis, "unavailable", "A failed check is not replaced by a style guess");
  assert.equal(asked, 0);
  // Somebody who asks for no source check still gets it.
  const only = await resolveAnalysis({ text: ENGLISH, locale: "en", useGemini: false, mlConfigured: true }, { requestMl: ml, getAssessment: async () => complete });
  assert.deepEqual([only.meta.engine, asked], ["ml", 1]);
});

test("several false claims are looked at again in one request, each with its own question", async (t) => {
  const text = CLAIMS.join(" ");
  const { result, asked } = await check(t, { text, claims: CLAIMS.map(quote => claim(quote, "CONTRADICTED")), secondJudge: true, shares: [0.9, 0.01] });
  assert.equal(asked.second.length, 1);
  const [body] = asked.second;
  assert.equal(body.model, SECOND_JUDGE_MODEL);
  assert.deepEqual(Object.keys(body.questions), ["claim_1", "claim_2"]);
  assert.ok(body.input.includes(`CLAIM 1: ${CLAIMS[0]}`) && body.input.includes(`CLAIM 2: ${CLAIMS[1]}`));
  // The user's words are untrusted: they never become part of a question.
  assert.ok(CLAIMS.every(words => !JSON.stringify(body.questions).includes(words)));
  assert.deepEqual(result.claims.map(item => item.assessment), ["CONTRADICTED", "UNVERIFIED"]);
  assert.equal(result.label, "FAKE");
});

test("an answer for one of several claims changes only that claim", async (t) => {
  const { result, saved } = await check(t, { text: CLAIMS.join(" "), claims: CLAIMS.map(quote => claim(quote, "CONTRADICTED")), secondJudge: true, shares: [0.01, 7] });
  assert.deepEqual(result.claims.map(item => item.assessment), ["UNVERIFIED", "CONTRADICTED"]);
  assert.equal(saved["second-judge:unavailable:n"], 1);
});

/** Environment for one test, put back afterwards. */
async function withEnv(values, work) {
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  const set = (entries) => { for (const [key, value] of Object.entries(entries)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } };
  set(values);
  try { return await work(); } finally { set(before); }
}
const NO_REDIS = { UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: undefined, KV_REST_API_URL: undefined, KV_REST_API_TOKEN: undefined };

test("the month's credits run out for every kind of search together and come back with the next month", async () => {
  await withEnv({ ...NO_REDIS, NODE_ENV: "test", PROVIDER_BUDGET_NAMESPACE: "month-test", INTERNET_MONTHLY_MAX_CREDITS: "2" }, async () => {
    const december = Date.UTC(2026, 11, 22);
    assert.deepEqual([await reserveMonthlyCredit(december), await reserveMonthlyCredit(december), await reserveMonthlyCredit(december)], ["ok", "ok", "used-up"]);
    assert.equal(await reserveMonthlyCredit(Date.UTC(2027, 0, 1)), "ok");
  });
  await withEnv({ ...NO_REDIS, NODE_ENV: "production" }, async () => {
    assert.equal(await reserveMonthlyCredit(), "unavailable", "Production never counts in one server's memory");
  });
});

test("credits taken at the same moment cannot pass the ceiling, and a Redis failure stops the search", async (t) => {
  const counts = new Map();
  const commands = [];
  let down = false;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    if (down) throw new Error("redis down");
    // What Redis does with the script: read, compare and add in one step.
    return Response.json(JSON.parse(init.body).map(([command, , , key, limit]) => {
      commands.push(command);
      const used = counts.get(key) ?? 0;
      if (used >= Number(limit)) return { result: 0 };
      counts.set(key, used + 1);
      return { result: 1 };
    }));
  });
  const env = { ...NO_REDIS, UPSTASH_REDIS_REST_URL: "https://redis.invalid", UPSTASH_REDIS_REST_TOKEN: "test-only", NODE_ENV: "production",
    PROVIDER_BUDGET_NAMESPACE: "race-test", INTERNET_MONTHLY_MAX_CREDITS: "3" };
  await withEnv(env, async () => {
    const taken = await Promise.all(Array.from({ length: 8 }, () => reserveMonthlyCredit(Date.UTC(2026, 11, 22))));
    assert.deepEqual([taken.filter(item => item === "ok").length, taken.filter(item => item === "used-up").length], [3, 5]);
    assert.deepEqual([...counts], [["race-test:credits:month:2026-12", 3]]);
    assert.deepEqual([...new Set(commands)], ["eval"], "Never a read followed by a separate write");
    down = true;
    assert.equal(await reserveMonthlyCredit(), "unavailable");
  });
});

test("the chat has its own limits and takes nothing from the checks", async () => {
  await withEnv({ ...NO_REDIS, NODE_ENV: "test", PROVIDER_BUDGET_NAMESPACE: "chat-test", INTERNET_DAILY_MAX_REQUESTS: "1", CHAT_DAILY_MAX_REQUESTS: "3" }, async () => {
    const from = (address) => new Request("https://rufact.test", { headers: { "x-forwarded-for": address } });
    assert.equal((await rateLimitChatRequest(from("10.9.0.1"))).allowed, true);
    assert.equal((await rateLimitChatRequest(from("10.9.0.2"))).allowed, true);
    assert.equal((await rateLimitTelegramChat("chat-test-user")).allowed, true);
    assert.equal((await rateLimitChatRequest(from("10.9.0.3"))).allowed, false, "One daily limit for the site's chat and the bot's");
    assert.equal((await rateLimitInternetRequest(from("10.9.0.1"))).allowed, true, "The only check of the day is still there");
    assert.equal((await rateLimitInternetRequest(from("10.9.0.2"))).allowed, false);
  });
});

test("a monthly ceiling of zero stops every search, and an unreadable one never means the default", async () => {
  for (const [value, expected] of [["0", "used-up"], ["-5", "unavailable"], ["off", "unavailable"], ["9e9", "unavailable"], ["", "ok"], [undefined, "ok"]]) {
    await withEnv({ ...NO_REDIS, NODE_ENV: "test", PROVIDER_BUDGET_NAMESPACE: "ceiling", INTERNET_MONTHLY_MAX_CREDITS: value }, async () => {
      assert.equal(await reserveMonthlyCredit(), expected, String(value));
    });
  }
});

test("a plan holder's second search is counted in the pool that let the check in", async () => {
  await withEnv({ ...NO_REDIS, NODE_ENV: "test", PROVIDER_BUDGET_NAMESPACE: "second-paid", INTERNET_DAILY_MAX_REQUESTS: "1000", INTERNET_MONTHLY_MAX_CREDITS: "1" }, async () => {
    let asked = 0;
    const pool = (allowed, configured = true) => async () => { asked += 1; return { allowed, configured }; };
    assert.equal(await reserveSecondSearch(pool(false)), "used-up");
    assert.equal(await reserveSecondSearch(pool(false, false)), "unavailable");
    assert.equal(await reserveSecondSearch(pool(true)), "ok", "A refused pool took nothing from the month");
    assert.equal(await reserveSecondSearch(pool(true)), "used-up", "The month's ceiling holds for plan holders too");
    assert.equal(asked, 4);
  });
});

test("a second search takes a credit from the day's shared allowance and from the month's", async () => {
  const from = (address) => new Request("https://rufact.test", { headers: { "x-forwarded-for": address } });
  await withEnv({ ...NO_REDIS, NODE_ENV: "test", PROVIDER_BUDGET_NAMESPACE: "second-day", INTERNET_DAILY_MAX_REQUESTS: "43", INTERNET_MONTHLY_MAX_CREDITS: "900" }, async () => {
    // The memory counters are shared by every test in this file, so the allowance is used up first and then measured.
    let taken = 0;
    while (await reserveSecondSearch() === "ok") taken += 1;
    assert.ok(taken > 0 && taken <= 43);
    assert.equal((await rateLimitInternetRequest(from("10.8.0.1"))).allowed, false, "Checks and second searches share one daily allowance");
  });
  await withEnv({ ...NO_REDIS, NODE_ENV: "test", PROVIDER_BUDGET_NAMESPACE: "second-month", INTERNET_DAILY_MAX_REQUESTS: "1000", INTERNET_MONTHLY_MAX_CREDITS: "1" }, async () => {
    assert.deepEqual([await reserveSecondSearch(), await reserveSecondSearch()], ["ok", "used-up"]);
  });
  await withEnv({ ...NO_REDIS, NODE_ENV: "production", RATE_LIMIT_HASH_SECRET: "x".repeat(32) }, async () => {
    assert.equal(await reserveSecondSearch(), "unavailable");
  });
});

test("counters say what a check cost and why an answer was refused, and hold no text", async (t) => {
  const bad = { ...claim("Words that are not in the text.", "SUPPORTED") };
  let turn = 0;
  const { saved } = await check(t, { judge: () => answer([(turn += 1) === 1 ? bad : claim(CLAIMS[0], "SUPPORTED")]) });
  assert.equal(saved["credits:en:n"], 1);
  assert.equal(saved["tokens-in:main:n"], 6_000);
  assert.equal(saved["tokens-out:main:n"], 640);
  assert.equal(saved["refused:claim-quote:n"], 1);
  assert.equal(saved["coverage:en-complete:n"], 1);
  assert.equal(saved["gemini:ok:n"], 1);
  for (const field of Object.keys(saved)) assert.match(field, /^[a-z-]+:[a-z0-9-]+:(?:n|ms|lt\d+s|gte25s)$/u);
  assert.doesNotMatch(JSON.stringify(saved), /Carlsen|chess|example|test-only/iu);
});

test("both Uzbek alphabets are counted apart, and counters are written once, after the answer", async () => {
  assert.equal(languageLabel("uz", "Toshkent O‘zbekiston poytaxti."), "uz-latn");
  assert.equal(languageLabel("uz", "Тошкент Ўзбекистон пойтахти, BMT."), "uz-cyrl");
  assert.equal(languageLabel("ru", "Ташкент"), "ru");
  assert.equal(languageLabel("anything else", "x"), "unknown");
  const writes = [];
  const batch = telemetryBatch(async (increments) => { writes.push(increments); });
  batch.record("check", "web-uz-latn-unsure", 4_000);
  batch.count("credits", "Not A Label!", 2);
  assert.equal(writes.length, 0);
  await batch.flush();
  assert.deepEqual(writes, [{ "check:web-uz-latn-unsure:n": 1, "check:web-uz-latn-unsure:ms": 4_000, "check:web-uz-latn-unsure:lt6s": 1, "credits:other:n": 2 }]);
  await assert.doesNotReject(telemetryBatch(async () => { throw new Error("redis down"); }).flush());
});
