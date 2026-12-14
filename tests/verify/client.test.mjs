import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as flush } from "node:timers/promises";
import { AnalysisRequestError, getPublicVerdict } from "../../lib/api.ts";
import { describeVerdict } from "../../lib/verdict-presentation.ts";
import { verdictCopy } from "../../lib/verdict-copy.ts";
import { verify } from "../../lib/server/verify/pipeline.ts";
import { checkV5 } from "../../lib/verify/client.ts";
import { projectVerification } from "../../lib/verify/project.ts";
import { readVerifyFlags } from "../../lib/verify/flags.ts";
import { timingFor } from "../../lib/verify/timing.ts";
import { cbuRate } from "./helpers/providers.mjs";

const text = "Oʻzbekiston Markaziy bankining rasmiy kursi 1 USD = 12 172,12 soʻm.";
const now = Date.parse("2026-12-13T08:00Z");
const id = crypto.randomUUID();
const token = "a".repeat(64);
const accepted = { v: 5, type: "accepted", checkId: id, resultToken: token, ttlSeconds: 3600,
  serverNow: new Date(now).toISOString(), deadlineAt: new Date(now + 60_000).toISOString() };
const signal = new AbortController().signal;
const verifyRate = (input = text, overrides = {}) => verify({
  id, text: input, startedAt: now, now: () => now, signal, timing: timingFor(60),
  flags: readVerifyFlags({ VERIFY_V5_ENABLED: "true" }), spend: async () => true,
  providers: { rates: async () => [cbuRate({ Date: "13.12.2026" })], ...overrides },
});
const ndjson = (...parts) => new Response(parts.map(event => JSON.stringify(event) + "\n").join(""),
  { headers: { "Content-Type": "application/x-ndjson" } });
const result = verification => ({ v: 5, type: "result", verification });

test("one retry before acceptance reuses the same request and never submits after cancellation", async () => {
  const calls = [];
  const verified = await verifyRate();
  const response = await checkV5(text, "en", signal, async (_path, init) => {
    calls.push(JSON.parse(init.body));
    if (calls.length === 1) throw new TypeError("interrupted");
    return ndjson(accepted, result(verified));
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(getPublicVerdict(response).label, "REAL");
  await assert.rejects(checkV5(text, "en", AbortSignal.abort(), async () => {
    calls.push("unexpected");
    return ndjson();
  }), { kind: "cancelled" });
  assert.equal(calls.length, 2);
});

test("only disabled v5 falls back, and rate limits propagate to existing UI errors", async () => {
  assert.equal(await checkV5(text, "uz", signal, async () => new Response(null, { status: 404 })), null);
  await assert.rejects(checkV5(text, "uz", signal, async () =>
    new Response(null, { status: 429, headers: { "Retry-After": "9" } })),
  e => e instanceof AnalysisRequestError && e.kind === "rate-limited" && e.retryAfterSeconds === 9);
});

test("truncated stream recovers via private GET, tolerating a transient outage and Retry-After", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const verified = await verifyRate();
  const pending = checkV5(text, "en", signal, async (path, init) => {
    calls.push([path, init]);
    if (calls.length === 1) return ndjson(accepted);
    if (calls.length === 2) throw new TypeError("connection lost");
    if (calls.length === 3) return new Response(null, { status: 429, headers: { "Retry-After": "7" } });
    return Response.json({ status: "done", verification: verified });
  });
  // Keep the original failure observable without causing an unhandled rejection during timer advances.
  void pending.catch(() => {});
  await flush();
  for (const delay of [2000, 3000, 6999]) {
    t.mock.timers.tick(delay);
    await flush();
  }
  assert.equal(calls.length, 3);
  t.mock.timers.tick(1);
  assert.equal((await pending).geminiReview.label, "REAL");
  assert.equal(calls.length, 4);
  for (const [path, options] of calls.slice(1)) {
    assert.equal(path, "/api/v2/check/" + id);
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["x-rufact-result-token"], token);
  }
});

test("explicit cancellation interrupts a stalled stream or polling delay and sends one DELETE", async () => {
  for (const stall of [true, false]) {
    const abort = new AbortController();
    const calls = [];
    const pending = checkV5(text, "ru", abort.signal, async (url, init) => {
      calls.push([url, init]);
      if (init.method === "DELETE") return Response.json({ status: "cancelling" });
      if (!stall) return ndjson(accepted);
      return new Response(new ReadableStream({
        start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify(accepted) + "\n")); },
      }), { headers: { "Content-Type": "application/x-ndjson" } });
    });
    await flush();
    abort.abort();
    await assert.rejects(pending, { kind: "cancelled" });
    assert.deepEqual(calls.map(([url, init]) => [url, init.method]),
      [["/api/v2/check", "POST"], ["/api/v2/check/" + id, "DELETE"]]);
    assert.equal(calls[1][1].headers["x-rufact-result-token"], token);
    assert.equal(calls[1][1].redirect, "error");
  }
});

test("the stream binds one v5 acceptance and one result to the same check", async () => {
  const done = result(await verifyRate());
  for (const events of [
    [done], [{ ...accepted, v: 4 }, done], [accepted, { ...accepted, resultToken: "b".repeat(64) }, done],
    [accepted, { ...done, verification: { ...done.verification, checkId: crypto.randomUUID() } }],
    [accepted, { type: "error", v: 5, code: "check-unavailable" }, done],
  ]) {
    let calls = 0;
    await assert.rejects(checkV5(text, "en", signal, async () => {
      calls++;
      return ndjson(...events);
    }));
    assert.equal(calls, 1);
  }
});

test("reject inconsistent fields before presenting the source verdict", async () => {
  const rate = await verifyRate();
  assert.equal(projectVerification(rate, text, "uz").label, "REAL");
  for (const mutate of [
    v => { v.input.language = "xx"; }, v => { v.input.length += 1; },
    v => { v.claims[0].span.start = -text.length; }, v => { v.claims[0].reasons = ["unknown-code"]; },
    v => { v.claims[0].evidence[0].displayQuote = "Changed the date and amount"; },
    v => { v.claims[0].evidence[0].provenance = "snippet"; },
    v => { v.claims[0].evidence[0].stance = "refutes"; },
    v => { v.claims[0].reasons = ["unreported-conflict"]; },
    v => { v.claims[0].evidence[0].mismatch = "date"; },
    v => { v.claims[0].evidence[0].sourceId = "missing"; },
    v => { v.sources[0].url = "https://different.invalid/"; }, v => { v.sources[0].title = 42; },
    v => { v.queries = [{ claimId: "unknown", text: "irrelevant" }]; },
    v => { v.pipeline.partial = true; },
  ]) {
    const invalid = structuredClone(rate);
    mutate(invalid);
    assert.throws(() => projectVerification(invalid, text, "uz"));
  }
});

test("legacy display never presents decisive evidence that its citation renderer would silently drop", async () => {
  const verified = await verifyRate();
  const evidence = verified.claims[0].evidence[0];
  evidence.quote = evidence.displayQuote = "Long evidence. ".repeat(32).trim();
  assert.equal(projectVerification(verified, text, "en").label, "UNSURE");
});

test("bidirectional controls stay out of rendered claim text and provider errors remain separate", async () => {
  const input = text.replace("bank", "ba\u202enk");
  const v5 = await verifyRate(input);
  assert.equal(v5.claims[0].quote, input);
  assert.equal(projectVerification(v5, input, "en").claims[0].quote, text);
  const failed = await verifyRate(text, { rates: async () => { throw new Error("fixture"); } });
  const v4 = projectVerification(failed, text, "uz");
  assert.equal(v4.status, "unavailable");
  assert.equal(v4.label, undefined);
});

test("the result survives UTF-8 packet boundaries without a trailing newline", async () => {
  const done = result(await verifyRate());
  const bytes = new TextEncoder().encode(JSON.stringify(accepted) + "\n" + JSON.stringify(done));
  const start = bytes.indexOf(0xca);
  assert.ok(start > 0, "Uzbek apostrophe spans two bytes");
  const r = await checkV5(text, "en", signal, async () => new Response(new ReadableStream({
    start(c) { c.enqueue(bytes.slice(0, start + 1)); c.enqueue(bytes.slice(start + 1)); c.close(); },
  })));
  assert.equal(r.geminiReview.claims[0].quote, text);
});

test("a stalled stream recovers on a server-relative deadline even for a longer profile", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const window = { ...accepted, deadlineAt: new Date(now + 118_000).toISOString() };
  const verified = await verifyRate();
  let polls = 0;
  const pending = checkV5(text, "ru", signal, async (_url, init) => {
    if (init.method === "POST") return new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode(JSON.stringify(window) + "\n")); },
    }));
    return Response.json(++polls < 9 ? { status: "running" } : { status: "done", verification: verified });
  });
  void pending.catch(() => {});
  await flush();
  for (const seconds of [15, 2, 3, 5, 8, 13, 15, 15, 15, 15]) {
    t.mock.timers.tick(seconds * 1000);
    await flush();
  }
  assert.equal((await pending).geminiReview.label, "REAL");
  assert.equal(polls, 9);
});

test("expired tokens stop polling and never start another check", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const pending = checkV5(text, "uz", signal, async (_url, init) => {
    calls.push(init.method ?? "GET");
    return init.method === "POST" ? ndjson(accepted) : new Response(null, { status: 404 });
  });
  await flush();
  t.mock.timers.tick(2000);
  await assert.rejects(pending, { kind: "unavailable", status: 404 });
  assert.deepEqual(calls, ["POST", "GET"]);
});

test("opinions and questions receive neutral guidance without a source badge or outage warning", async () => {
  for (const [input, heading] of [["This is good.", verdictCopy.en.opinionsOnly], ["Is this true?", verdictCopy.en.noClaims]]) {
    const verified = await verifyRate(input);
    const response = await checkV5(input, "en", signal, async () => ndjson(accepted, result(verified)));
    const presentation = describeVerdict(response, "en");
    assert.equal(response.meta.externalSourcesChecked, false);
    assert.equal(presentation.failure, null);
    assert.equal(presentation.headline, heading);
    assert.equal(presentation.tone, "neutral");
    assert.equal(presentation.basisLabel, verdictCopy.en.basisNone);
  }
});

test("a supported amount alongside an opinion cannot turn a partial v5 headline into REAL", async () => {
  const input = text + "\nThis is good.";
  const verified = await verifyRate(input);
  assert.equal(verified.headline.value, "PARTLY_VERIFIED");
  const response = await checkV5(input, "en", signal, async () => ndjson(accepted, result(verified)));
  assert.equal(getPublicVerdict(response).label, "UNSURE");
  assert.deepEqual(response.geminiReview.claims.map(c => c.assessment), ["SUPPORTED", "NOT_APPLICABLE"]);
});

test("a deterministic correction displays only its complete source row, including date and nominal amount", async () => {
  const input = text.replace("rasmiy", "13.12.2026 rasmiy").replace("12 172,12", "15 100,01");
  const verified = await verifyRate(input);
  assert.equal(verified.headline.value, "CONTAINS_FALSE");
  verified.claims[0].correction.source = "unsupported replacement text";
  const review = projectVerification(verified, input, "en");
  assert.equal(review.label, "FAKE");
  assert.equal(review.claims[0].correction.text, "1 USD = 12172.12 UZS (2026-12-13)");
  assert.deepEqual(review.claims[0].correction.evidence, review.claims[0].evidence);
});

test("a running check stops at the server-relative deadline without cancelling the job", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  const pending = checkV5(text, "en", signal, async (_url, init) => {
    calls.push(init.method ?? "GET");
    return init.method === "POST" ? ndjson({ ...accepted, deadlineAt: accepted.serverNow }) :
      Response.json({ status: "running" });
  });
  await flush();
  for (const delay of [2000, 3000, 4999]) {
    t.mock.timers.tick(delay);
    await flush();
  }
  t.mock.timers.tick(1);
  await assert.rejects(pending, { kind: "timeout" });
  assert.deepEqual(calls, ["POST", "GET", "GET"]);
});
