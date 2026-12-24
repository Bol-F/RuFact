import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { requestAnalysisAssessment } from "#src/modules/verification/application/check-engine.ts";
import { resolveAnalysis } from "#src/modules/verification/application/resolve-analysis.ts";
import { answerRate } from "#src/modules/verification/application/evidence/rate-answer.ts";
import { forgetOfficialFigures, OFFICIAL_PROVIDERS } from "#src/modules/verification/infrastructure/official-figures.ts";
import { handleCheck } from "#src/modules/verification/server/v2/http.ts";
import { CHECK_CONTRACT_VERSION } from "#src/modules/verification/domain/contract.ts";
import { readVerifyFlags } from "#src/modules/verification/domain/flags.ts";
import { cbuRate, geminiBody } from "./helpers/providers.mjs";

// The v2 API carries a check. What it checks is the engine of the website and the bot, so the tests run that engine.
const text = "Oʻzbekiston Prezidenti yangi farmon imzoladi.";
const url = "https://president.uz/uz/lists/view/101";
const PATH = "https://test.invalid/api/v2/check";
const startedAt = Date.parse("2026-12-13T08:00Z");

const assessment = (quote, evidenceQuote) => ({
  label: "REAL", certainty: "high", explanation: "Manba bu da’voni tasdiqlaydi.", warningSigns: [], coverage: "complete",
  claims: [{ quote, kind: "FACTUAL", assessment: "SUPPORTED", explanation: "Rasmiy sahifa shuni aytadi.",
    evidence: [{ sourceId: "source-1", quote: evidenceQuote }], correction: null }],
});

/** The shared engine with a fake network, as `src/modules/verification/server/v2/endpoint.ts` connects the real one. */
function engine({ calls, page = text, quoted = page }) {
  return async (input, { signal }) => {
    let findings = [];
    const analysis = await resolveAnalysis({ text: input, locale: "uz", useGemini: true, mlConfigured: false }, {
      requestMl: async () => assert.fail("the v2 API must not ask the wording model"),
      getAssessment: (body, locale, inputLanguage) => requestAnalysisAssessment({
        text: body, locale, inputLanguage, signal, tavilyApiKey: "test", geminiApiKey: "test", model: "test-model", record: () => {},
        providers: OFFICIAL_PROVIDERS, answerFromTable: answerRate, findings: found => { findings = found; },
        fetchImpl: async (target, init) => {
          const host = new URL(String(target)).host;
          calls.push(host);
          if (host === "api.tavily.com") return Response.json({ query: JSON.parse(init.body).query, results: page ? [{ url, title: "Fixture", content: page, score: 0.9 }] : [] });
          if (host === "cbu.uz") return Response.json([cbuRate({ Date: "13.12.2026" })]);
          return Response.json(geminiBody(assessment(input, quoted)));
        },
      }),
    });
    return { analysis, findings };
  };
}

function fixture(options = {}) {
  const calls = [], rows = new Map();
  return { calls, rows, id: crypto.randomUUID(), now: () => startedAt, windowMs: 27_000,
    flags: readVerifyFlags({ VERIFY_V5_ENABLED: "true" }), check: engine({ calls, ...options }),
    namespace: "fixture", secret: "x".repeat(32), identity: "synthetic", retain: () => {},
    limit: async () => ({ allowed: true, configured: true }),
    store: { get: async key => rows.get(key) ?? null, put: async (key, value, ttl, onlyNew) => {
      if (onlyNew && rows.has(key)) return false;
      assert.ok(ttl > 0 && ttl <= 86_400);
      rows.set(key, structuredClone(value));
      return true;
    } } };
}
const post = (d, input = text, headers = {}) => new Request(PATH, { method: "POST",
  headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: input, clientRequestId: d.id }) });
const events = async response => (await response.text()).trim().split("\n").map(line => JSON.parse(line));

test("a check through the v2 API gives the website's own answer and the engine's word for each claim", async () => {
  const d = fixture();
  const [accepted, last] = await events(await handleCheck(post(d), d));
  assert.equal(accepted.type, "accepted");
  assert.equal(last.type, "result");
  assert.equal(last.result.contract, CHECK_CONTRACT_VERSION);
  assert.equal(last.result.checkId, accepted.checkId);
  assert.equal(last.result.analysis.geminiReview.label, "REAL");
  assert.equal(last.result.analysis.geminiReview.sources[0].url, url);
  assert.equal(last.result.analysis.confidence, 0, "nothing here is a percentage");
  assert.deepEqual(last.result.findings, [{ id: "claim-1", status: "CHECKED", verdict: "SUPPORTED" }]);
  assert.deepEqual(d.calls, ["api.tavily.com", "generativelanguage.googleapis.com"]);
});

test("replayed request recovers by private token without spending again", async () => {
  const d = fixture();
  const stream = async () => events(await handleCheck(post(d), d));
  const first = await stream();
  d.identity = "other-network";
  const replay = await stream();
  assert.equal(first.at(-1).type, "result");
  assert.equal(first[0].checkId, replay[0].checkId);
  assert.equal(first[0].resultToken, replay[0].resultToken);
  assert.deepEqual(replay.at(-1), first.at(-1));
  assert.equal(d.rows.size, 1, "one atomic running record");
  assert.ok(!JSON.stringify([...d.rows.values()]).includes(first[0].resultToken));
  assert.equal(d.calls.length, 2);
  const get = token => handleCheck(new Request(PATH, { headers: { "x-rufact-result-token": token } }), d, first[0].checkId);
  assert.equal((await get("0".repeat(64))).status, 404);
  assert.equal((await (await get(first[0].resultToken)).json()).status, "done");
  assert.equal((await handleCheck(post(d, text, { origin: "https://other.invalid" }), d)).status, 403);
  assert.equal((await handleCheck(post(d), { ...d, flags: readVerifyFlags({}) })).status, 404);
  assert.equal((await handleCheck(post(d), { ...d, flags: readVerifyFlags({ VERIFY_V5_ENABLED: "true", VERCEL_ENV: "production" }) })).status, 404);
});

test("a request over the limit, too large or of the wrong shape starts no check", async () => {
  const d = fixture();
  const status = async (request, more = {}) => (await handleCheck(request, { ...d, ...more })).status;
  assert.equal(await status(post(d), { limit: async () => ({ allowed: false, configured: true }) }), 429);
  assert.equal(await status(post(d), { limit: async () => ({ allowed: false, configured: false }) }), 503);
  assert.equal(await status(post(d, "a".repeat(5_001))), 400);
  assert.equal(await status(post(d, "я".repeat(15_000))), 413);
  assert.equal(await status(post({ id: "not-a-uuid" })), 400);
  assert.equal(await status(post(d, text, { "content-type": "text/plain" })), 415);
  assert.equal(await status(post(d), { secret: "short" }), 503);
  assert.deepEqual([d.calls.length, d.rows.size], [0, 0]);
});

test("a lost worker cannot strand an authenticated result in running forever", async () => {
  const d = fixture();
  const [accepted] = await events(await handleCheck(post(d), d));
  const row = [...d.rows.values()][0];
  row.status = "running";
  delete row.result;
  d.now = () => startedAt + d.windowMs + 1_000;
  const get = new Request(`${PATH}/${accepted.checkId}`, { headers: { "x-rufact-result-token": accepted.resultToken } });
  assert.deepEqual(await (await handleCheck(get, d, accepted.checkId)).json(), { status: "failed" });
});

test("a calculation and an official rate need neither a search nor a model", async (t) => {
  // The engine reads the real clock, and a rate set more than two weeks before "today" is not accepted.
  t.mock.method(Date, "now", () => startedAt);
  forgetOfficialFigures();
  const d = fixture();
  const sum = (await events(await handleCheck(post(d, "2 + 2 = 5"), d))).at(-1).result;
  assert.equal(sum.analysis.label, "FAKE");
  assert.deepEqual([sum.findings, d.calls], [[], []]);
  d.id = crypto.randomUUID();
  const rate = (await events(await handleCheck(post(d, "Oʻzbekiston Markaziy bankining rasmiy kursi 1 USD = 12 172,12 soʻm."), d))).at(-1).result;
  assert.equal(rate.analysis.geminiReview.label, "REAL");
  assert.deepEqual([rate.findings[0].verdict, d.calls], ["SUPPORTED", ["cbu.uz"]]);
  forgetOfficialFigures();
});

test("stream loss permits retrieval and explicit cancellation interrupts a pending provider", async () => {
  const d = fixture();
  let started, job;
  const ready = new Promise(resolve => { started = resolve; });
  d.check = (_text, { signal }) => {
    started();
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
  };
  d.retain = promise => { job = promise; };
  const response = await handleCheck(post(d), d);
  const reader = response.body.getReader();
  const { checkId, resultToken } = JSON.parse(new TextDecoder().decode((await reader.read()).value));
  await ready;
  await reader.cancel();
  const request = method => handleCheck(new Request(`${PATH}/${checkId}`, { method, headers: { "x-rufact-result-token": resultToken } }), d, checkId);
  assert.equal((await (await request("GET")).json()).status, "running");
  assert.equal((await request("DELETE")).status, 202);
  await job;
  // A cancelled check says nothing about the text: no verdict and no half answer.
  assert.deepEqual(await (await request("GET")).json(), { status: "failed" });
});

test("an engine that answers after it was cancelled leaves no result", async () => {
  const d = fixture();
  const answer = await d.check(text, { signal: new AbortController().signal });
  d.check = async (_text, { signal }) => {
    [...d.rows.keys()].forEach(key => d.rows.set(`${key}:cancel`, { cancelled: true }));
    await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
    return answer;
  };
  assert.deepEqual((await events(await handleCheck(post(d), d))).at(-1), { v: 2, type: "error", code: "check-unavailable" });
});

test("a result that was stored just before the cancellation, or finished long ago, is removed", async () => {
  const stored = (d) => JSON.stringify([...d.rows.values()]);
  const ask = async (d, method, { checkId, resultToken }) => handleCheck(new Request(`${PATH}/${checkId}`, { method, headers: { "x-rufact-result-token": resultToken } }), d, checkId);
  // The wish arrives while the finished result is being written.
  const late = fixture();
  const put = late.store.put;
  late.store.put = async (key, value, ...rest) => {
    const done = await put(key, value, ...rest);
    if (value.status === "done") await put(`${key}:cancel`, { cancelled: true }, 60);
    return done;
  };
  assert.deepEqual((await events(await handleCheck(post(late), late))).at(-1), { v: 2, type: "error", code: "check-unavailable" });
  assert.doesNotMatch(stored(late), /farmon/u);
  // A finished check is deleted, and a repeat of the same request starts no new paid work.
  const d = fixture();
  const [accepted, ...rest] = await events(await handleCheck(post(d), d));
  assert.equal(rest.at(-1).type, "result");
  assert.match(stored(d), /farmon/u);
  const deleted = await ask(d, "DELETE", accepted);
  assert.deepEqual([deleted.status, await deleted.json()], [200, { status: "deleted" }]);
  assert.doesNotMatch(stored(d), /farmon/u);
  assert.deepEqual(await (await ask(d, "GET", accepted)).json(), { status: "failed" });
  const calls = d.calls.length;
  assert.equal((await events(await handleCheck(post(d), d))).at(-1).type, "error");
  assert.equal(d.calls.length, calls);
});

test("invented, foreign, missing and failed evidence give no confirmation", async () => {
  const invented = fixture({ quoted: "Completely different words that no page contains." });
  assert.notEqual((await events(await handleCheck(post(invented), invented))).at(-1).result.analysis.geminiReview.label, "REAL");
  assert.ok(invented.calls.includes("generativelanguage.googleapis.com"), "the model did claim it");
  const empty = fixture({ page: "" });
  const none = (await events(await handleCheck(post(empty), empty))).at(-1).result;
  assert.notEqual(none.analysis.geminiReview.label, "REAL");
  assert.ok(none.findings.every(({ verdict }) => verdict === null || verdict === "UNVERIFIED"));
  const broken = fixture();
  broken.check = async () => { throw new Error("down"); };
  assert.deepEqual((await events(await handleCheck(post(broken), broken))).at(-1), { v: 2, type: "error", code: "check-unavailable" });
});
