import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { requestAnalysisAssessment } from "../lib/server/analysis-search.ts";
import { DEFAULT_GEMINI_MODEL } from "../lib/server/gemini-review-core.ts";
import { fingerprint, limitWatch, loadClaims, newTape, parseJsonl, recordingFetch, replayFetch, score, stratumOf, wilson } from "../scripts/evaluate-claims.mjs";

test("the claim set is well formed and balanced per language", () => {
  const items = loadClaims();
  assert.ok(items.length >= 90);
  const strata = new Map();
  for (const item of items) {
    const s = stratumOf(item);
    strata.set(s, (strata.get(s) ?? 0) + 1);
  }
  assert.deepEqual([...strata.keys()].sort(), ["en", "ru", "uz-cyrl", "uz-latn"]);
  for (const n of strata.values()) assert.ok(n >= 20);
  assert.ok(items.some((i) => i.gold === "UNSURE") && items.some((i) => i.gold === "FAKE") && items.some((i) => i.gold === "REAL"));
  // Uzbek Cyrillic items are really Cyrillic and Latin ones are not.
  for (const item of items.filter((i) => i.lang === "uz")) {
    assert.equal(/[Ѐ-ӿ]/.test(item.text), item.script === "cyrillic", item.id);
  }
});

test("the 250-fact set has the same facts and answers in all three languages", () => {
  const items = loadClaims(readFileSync(new URL("../data/eval/claims.v2.jsonl", import.meta.url), "utf8"));
  assert.equal(items.length, 750);
  const facts = Map.groupBy(items, (item) => item.id.slice(0, -3));
  assert.equal(facts.size, 250);
  for (const [fact, versions] of facts) {
    assert.deepEqual(versions.map((item) => item.lang), ["uz", "ru", "en"], fact);
    assert.equal(new Set(versions.map((item) => `${item.gold} ${item.topic} ${item.source}`)).size, 1, fact);
    assert.match(versions[0].source, /^https:\/\//u, fact);
  }
  const first = [...facts.values()].map((versions) => versions[0]);
  const count = (topic) => first.filter((item) => item.topic === topic).length;
  assert.deepEqual([count("general"), count("uzbekistan"), count("news")], [50, 150, 50]);
  assert.equal(first.filter((item) => item.gold === "REAL").length, 134);
});

test("loadClaims rejects duplicates and bad labels", () => {
  const row = (o) => JSON.stringify({ id: "a", lang: "en", script: "latin", gold: "REAL", text: "x", ...o });
  assert.throws(() => loadClaims(`${row({})}\n${row({})}`), /duplicate/);
  assert.throws(() => loadClaims(row({ gold: "TRUE" })), /gold/);
  assert.throws(() => parseJsonl("{", "x"), /not JSON/);
});

test("score separates correct, hedged, flipped, unavailable and missing", () => {
  const items = [
    { id: "a", lang: "en", script: "latin", gold: "REAL", text: "." },
    { id: "b", lang: "en", script: "latin", gold: "FAKE", text: "." },
    { id: "c", lang: "en", script: "latin", gold: "FAKE", text: "." },
    { id: "d", lang: "en", script: "latin", gold: "REAL", text: "." },
    { id: "e", lang: "en", script: "latin", gold: "UNSURE", text: "." },
    { id: "f", lang: "en", script: "latin", gold: "REAL", text: "." },
  ];
  const records = [
    { id: "a", outcome: "REAL", ms: 1000 },
    { id: "b", outcome: "UNSURE", ms: 2000 },
    { id: "c", outcome: "REAL", ms: 3000 },
    { id: "d", outcome: "UNAVAILABLE", ms: 4000 },
    { id: "e", outcome: "FAKE", ms: 5000 },
  ];
  const en = score(items, records).en;
  assert.equal(en.n, 6);
  assert.equal(en.missing, 1);
  assert.deepEqual([en.correct.count, en.hedged.count, en.flipped.count, en.correct.of], [1, 1, 1, 3]);
  assert.equal(en.unavailable.count, 1);
  assert.deepEqual(en.unsureGold, { correct: 0, of: 1, confidentOnUnsure: 1 });
  assert.equal(en.latencyMs.max, 5000);
  assert.throws(() => score(items, [{ id: "a", outcome: "MAYBE" }]), /bad row/);
});

test("wilson interval is sane", () => {
  assert.deepEqual(wilson(0, 0), { rate: null, low: null, high: null });
  const w = wilson(20, 25);
  assert.ok(w.low < 0.8 && w.high > 0.8 && w.low > 0.6 && w.high < 0.93);
  assert.equal(wilson(25, 25).high, 1);
});

// Deterministic fixtures only: the "providers" below are stand-ins, so nothing is contacted.
const ITEM = { id: "t1", lang: "uz", script: "latin", gold: "REAL", text: "Toshkent O'zbekiston poytaxti." };
const SOURCE = "Toshkent — O‘zbekiston Respublikasining poytaxti.";
const GOOD = {
  label: "REAL", certainty: "high", coverage: "complete", explanation: "Manbalar buni to‘liq tasdiqlaydi.", warningSigns: [],
  claims: [{ quote: ITEM.text, kind: "FACTUAL", assessment: "SUPPORTED", explanation: "Manbalar buni to‘liq tasdiqlaydi.",
    evidence: [{ sourceId: "source-1", quote: SOURCE }], correction: null }],
};
const gemini = (reply) => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply) }] } }] });
function providers(replies) {
  const calls = { search: 0, judge: 0 };
  const base = async (input) => {
    if (String(input).startsWith("https://api.tavily.com/")) {
      calls.search++;
      return Response.json({ query: "q", results: [{ title: "Toshkent", url: "https://gov.uz/uz/pages/toshkent", content: SOURCE }] });
    }
    return gemini(replies[Math.min(calls.judge++, replies.length - 1)]);
  };
  return { base, calls };
}
const run = (fetchImpl) => requestAnalysisAssessment({
  text: ITEM.text, locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
  model: DEFAULT_GEMINI_MODEL, record: () => {}, fetchImpl,
});

test("a tape replays a check with no provider call and gives the same result", async () => {
  const { base, calls } = providers([GOOD]);
  const tape = newTape(ITEM);
  const first = await run(recordingFetch(base, tape));
  assert.equal(first.label, "REAL");
  assert.deepEqual(calls, { search: 1, judge: 1 });
  // Only answers are kept: no key and no request.
  const written = JSON.stringify(tape);
  assert.ok(!written.includes("test-only-key"));
  assert.equal(tape.text, fingerprint(ITEM.text));
  assert.equal(tape.judge.length, 1);

  const { fetchImpl, state } = replayFetch(JSON.parse(written));
  const again = await run(fetchImpl);
  assert.deepEqual(again, first);
  assert.deepEqual(calls, { search: 1, judge: 1 });
  assert.deepEqual(state, { exhausted: false, secondCalls: 0, secondRefused: false, liveCalls: 0, referenceCalls: 0, referenceRefused: false });
});

test("a failed attempt is on the tape too, and a missing answer is reported, never invented", async () => {
  const bad = { ...GOOD, claims: [{ ...GOOD.claims[0], quote: "Samarqand poytaxt." }] };
  const { base } = providers([bad, GOOD]);
  const tape = newTape(ITEM);
  assert.equal((await run(recordingFetch(base, tape))).label, "REAL");
  assert.equal(tape.judge.length, 2);
  assert.equal((await run(replayFetch(tape).fetchImpl)).label, "REAL");

  // The tape of a run that stopped after one bad answer cannot say what a retry would have returned.
  const short = { ...tape, judge: tape.judge.slice(0, 1) };
  const { fetchImpl, state } = replayFetch(short);
  const result = await run(fetchImpl);
  assert.equal(result.status, "unavailable");
  assert.equal(state.exhausted, true);
});

test("with a live judge only the search comes from the tape", async () => {
  const { base, calls } = providers([GOOD]);
  const tape = newTape(ITEM);
  await run(recordingFetch(base, tape));
  const { fetchImpl, state } = replayFetch({ ...tape, judge: [] }, base);
  assert.equal((await run(fetchImpl)).label, "REAL");
  assert.deepEqual(calls, { search: 1, judge: 2 });
  assert.deepEqual(state, { exhausted: false, secondCalls: 0, secondRefused: false, liveCalls: 1, referenceCalls: 0, referenceRefused: false });
});

test("a run stops after two claims in a row are refused for a used-up limit", () => {
  const reached = limitWatch();
  assert.equal(reached({ outcome: "UNAVAILABLE", reason: "rate-limited" }), false);
  assert.equal(reached({ outcome: "REAL" }), false);
  assert.equal(reached({ outcome: "UNAVAILABLE", reason: "search-rate-limited" }), false);
  assert.equal(reached({ outcome: "UNAVAILABLE", reason: "invalid-response" }), false);
  assert.equal(reached({ outcome: "UNAVAILABLE", reason: "rate-limited" }), false);
  assert.equal(reached({ outcome: "UNAVAILABLE", reason: "rate-limited" }), true);
});

test("each encyclopedia answer is kept under a fingerprint of its address and replayed for that address only", async () => {
  const tape = newTape({ id: "x", text: "t" });
  const first = "https://uz.wikipedia.org/w/api.php?gsrsearch=Udoytepa";
  const second = "https://uz.wikipedia.org/w/api.php?titles=Udoytepa&exintro=1";
  const record = recordingFetch(async (input) => Response.json({ from: String(input).includes("gsrsearch") ? "search" : "named" }), tape);
  await record(first);
  await record(second);
  assert.deepEqual(Object.keys(tape.reference).sort(), [fingerprint(first), fingerprint(second)].sort());
  // The address holds the words of the claim, so it is not on the tape.
  assert.doesNotMatch(JSON.stringify(tape), /Udoytepa/u);

  const { fetchImpl, state } = replayFetch(tape);
  assert.deepEqual(await (await fetchImpl(first)).json(), { from: "search" });
  assert.deepEqual(await (await fetchImpl(second)).json(), { from: "named" });
  assert.equal((await fetchImpl("https://uz.wikipedia.org/w/api.php?titles=Other")).status, 503);
  assert.equal(state.referenceCalls, 0);

  // A tape of the first kind kept one answer: it is the answer to the word search.
  const old = { ...newTape({ id: "y", text: "t" }), reference: { status: 200, body: "{\"old\":true}" } };
  const legacy = replayFetch(old);
  assert.deepEqual(await (await legacy.fetchImpl(first)).json(), { old: true });
  assert.equal((await legacy.fetchImpl(second)).status, 503);
});

test("with a fresh lookup the tape's encyclopedia answers are set aside and a refusal is noticed", async () => {
  const tape = { ...newTape({ id: "x", text: "t" }), reference: { status: 200, body: "{\"old\":true}" } };
  const address = "https://uz.wikipedia.org/w/api.php?gsrsearch=Udoytepa";
  const fresh = replayFetch(tape, null, async () => Response.json({ fresh: true }), true);
  assert.deepEqual(await (await fresh.fetchImpl(address)).json(), { fresh: true });
  assert.equal(fresh.state.referenceCalls, 1);
  assert.equal(fresh.state.referenceRefused, false);
  const refused = replayFetch(tape, null, async () => new Response("slow down", { status: 429 }), true);
  await refused.fetchImpl(address);
  assert.equal(refused.state.referenceRefused, true);
});
