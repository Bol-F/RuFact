import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { answerFromTape, fingerprint, limitWatch, loadClaims, meteredFetch, newTape, parseJsonl, recordingFetch, refuseExam, replayFetch, score, stratumOf, wilson, withoutNetwork, writeMeta } from "../../../scripts/evaluate-claims.mjs";
import { clusterInterval, compareRuns, factOf, formatComparison, formatLanguageTable, languageTable, loadSplits, signTest, takeSplit } from "../../../scripts/evaluation-report.mjs";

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
  const items = loadClaims(readFileSync(new URL("../../../data/eval/claims.v2.jsonl", import.meta.url), "utf8"));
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

test("the third development set names its sources and never borrows an exam fact", () => {
  const read = (name) => readFileSync(new URL(`../../../data/eval/${name}`, import.meta.url), "utf8");
  const items = loadClaims(read("claims.dev3.jsonl"));
  const known = new Map(loadClaims(read("claims.v2.jsonl")).map((item) => [item.id, item]));
  const splits = loadSplits();
  const isDev = (fact) => splits.get(fact) === "dev";
  assert.ok(items.length >= 60);
  assert.deepEqual(new Set(items.map((item) => item.kind)), new Set(["news", "quote", "outdated", "rate", "unknowable", "post", "multi", "mixed"]));
  const kept = [...known.values()].filter((item) => !isDev(factOf(item.id)));
  for (const item of items) {
    if (item.kind === "unknowable") assert.deepEqual([item.gold, item.source], ["UNSURE", null], item.id);
    else assert.match(item.source, /^https:\/\//u, item.id);
    assert.ok(!kept.some((other) => item.text.includes(other.text)), `${item.id} repeats a fact kept for the exam`);
    if (!item.facts) continue;
    assert.ok(item.facts.every(isDev), `${item.id} uses a fact outside the development set`);
    const golds = item.facts.map((fact) => known.get(`${fact}-${item.lang}`).gold);
    assert.equal(item.gold, golds.includes("FAKE") ? "FAKE" : "REAL", item.id);
  }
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

const v2 = () => loadClaims(readFileSync(new URL("../../../data/eval/claims.v2.jsonl", import.meta.url), "utf8"));

test("every fact is in one part, and no exam fact shares a source page with a development fact", () => {
  const items = v2(), places = loadSplits();
  const facts = Map.groupBy(items, (item) => factOf(item.id));
  assert.deepEqual([...places.keys()].sort(), [...facts.keys()].sort());
  const dev = takeSplit(items, "dev", places), exam = takeSplit(items, "exam", places);
  assert.deepEqual([dev.length, exam.length], [150, 474]);
  const pages = new Set(dev.map((item) => item.source));
  assert.deepEqual(exam.filter((item) => pages.has(item.source)).map((item) => item.id), []);
  assert.throws(() => takeSplit(items, "everything", places), /dev or exam/);
  assert.throws(() => loadSplits(JSON.stringify({ dev: ["a"], exam: ["a"], excluded: {} })), /in dev and in exam/);
});

test("exam claims are refused unless the run asks for the exam", () => {
  const places = new Map([["x-1", "dev"], ["x-2", "exam"]]);
  assert.throws(() => refuseExam([{ id: "x-1-uz" }, { id: "x-2-uz" }], false, places), /1 of these claims belong to the final exam/);
  assert.doesNotThrow(() => refuseExam([{ id: "x-2-uz" }], true, places));
  assert.doesNotThrow(() => refuseExam([{ id: "x-1-uz" }], false, places));
});

test("an offline replay cannot reach the network, and says so even when the check hides the failure", async () => {
  const real = globalThis.fetch;
  assert.equal(await withoutNetwork(async () => "done"), "done");
  await assert.rejects(withoutNetwork(async () => { await fetch("https://example.org").catch(() => {}); }), /1 network calls were tried and blocked/);
  assert.equal(globalThis.fetch, real);
});

test("the scoring model's saved answer is replayed, and a tape without one is marked", async () => {
  const wrong = { ...GOOD, label: "FAKE", claims: [{ ...GOOD.claims[0], assessment: "CONTRADICTED" }] };
  const share = (contradict) => Response.json({ answers: { stance: { probabilities: { contradict } } } });
  let asked = 0;
  const { base } = providers([wrong]);
  const withSecond = async (input) => String(input).endsWith("/decisions") ? (asked += 1, share(0.01)) : base(input);
  const check = (fetchImpl) => requestAnalysisAssessment({ text: ITEM.text, locale: "uz", inputLanguage: "uz", tavilyApiKey: "t", geminiApiKey: "g",
    model: DEFAULT_GEMINI_MODEL, record: () => {}, secondJudge: true, fetchImpl });
  const tape = newTape(ITEM);
  assert.equal((await check(recordingFetch(withSecond, tape))).label, "UNSURE");
  assert.deepEqual([asked, tape.second.length], [1, 1]);
  const again = replayFetch(tape);
  assert.equal((await check(again.fetchImpl)).label, "UNSURE");
  assert.deepEqual([asked, again.state.exhausted], [1, false]);
  const old = replayFetch({ ...tape, second: undefined });
  assert.equal((await check(old.fetchImpl)).label, "FAKE");
  assert.equal(old.state.exhausted, true);
});

test("a run counts its calls, credits and tokens from the providers' own answers", async () => {
  const { fetchImpl, spent } = meteredFetch(async (input) => String(input).includes("tavily")
    ? Response.json({ results: [], usage: { credits: 2 } })
    : Response.json({ usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, thoughtsTokenCount: 5 } }));
  await fetchImpl("https://api.tavily.com/search");
  const reply = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/models/m:generateContent");
  assert.equal((await reply.json()).usageMetadata.promptTokenCount, 100, "the check can still read the answer");
  await fetchImpl("https://generativelanguage.googleapis.com/v1beta/decisions");
  assert.deepEqual(spent, { searches: 1, credits: 2, gemini: 1, second: 1, reference: 0, tokensIn: 200, tokensOut: 50 });
  const silent = meteredFetch(async () => new Response("{}", { status: 429 }));
  await silent.fetchImpl("https://api.tavily.com/search");
  assert.deepEqual([silent.spent.searches, silent.spent.credits], [1, 0]);
});

test("a run file is not continued with other settings", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "rufact-eval-"));
  try {
    const out = path.join(folder, "run.jsonl");
    writeMeta(out, { model: "a", tape: "1" }, { commit: "c" });
    assert.equal(writeMeta(out, { model: "a", tape: "1" }, { commit: "c" }).model, "a");
    assert.throws(() => writeMeta(out, { model: "b", tape: "1" }, { commit: "c" }), /another model/);
  } finally { rmSync(folder, { recursive: true }); }
});

test("two runs are compared claim by claim, and missing answers are left out and counted", () => {
  const items = ["a", "b", "c", "d", "e"].map((id) => ({ id, lang: "uz", topic: "news", gold: "REAL", source: `https://s/${id}` }));
  const row = (id, outcome, more = {}) => ({ id, outcome, ...more });
  const before = [row("a", "UNSURE"), row("b", "REAL"), row("c", "FAKE"), row("d", "REAL"), row("e", "REAL")];
  const after = [row("a", "REAL"), row("b", "UNSURE"), row("c", "UNSURE"), row("d", "FAKE"), row("e", "REAL", { exhausted: true })];
  const { all, "uz news": news } = compareRuns(items, before, after);
  assert.deepEqual([all.n, all.missing], [4, 1]);
  assert.deepEqual(all.before, { right: 2, wrong: 1, unsure: 1, unavailable: 0 });
  assert.deepEqual(all.after, { right: 1, wrong: 1, unsure: 2, unavailable: 0 });
  assert.deepEqual([all.newlyRight, all.noLongerRight, all.newlyWrong, all.noLongerWrong], [["a"], ["b", "d"], ["d"], ["c"]]);
  assert.deepEqual(news.newlyRight, ["a"]);
  assert.match(formatComparison({ all }), /Release rule: holds/);
  assert.match(formatComparison({ all: { ...all, newlyRight: [] } }), /Release rule: FAILS/);
});

test("the sign test and the interval by source page are sane", () => {
  assert.equal(signTest(0, 0), 1);
  assert.equal(signTest(5, 0), 0.0625);
  assert.equal(signTest(3, 3), 1);
  const spread = Array.from({ length: 40 }, (_, i) => ({ cluster: `p${i}`, value: i % 2 }));
  const crowded = spread.map((item, i) => ({ ...item, cluster: `p${i % 2}` }));
  const wide = clusterInterval(crowded), narrow = clusterInterval(spread);
  assert.equal(narrow.mean, 0.5);
  assert.ok(narrow.low > 0.3 && narrow.high < 0.7, JSON.stringify(narrow));
  assert.deepEqual([wide.low, wide.high, wide.clusters], [0, 1, 2]);
  assert.deepEqual(clusterInterval(spread), narrow, "the same rows give the same interval");
});

test("the baseline replays a saved check as far as its tape goes and names what the tape lacks", async () => {
  const { base } = providers([GOOD]);
  const tape = newTape(ITEM);
  await run(recordingFetch(base, tape));
  assert.deepEqual(await answerFromTape(ITEM, tape, requestAnalysisAssessment), { id: "t1", outcome: "REAL", certainty: "high", claims: 1 });
  // A "false" the scoring model was never asked about keeps the judge's verdict, and says so.
  const wrong = { ...GOOD, label: "FAKE", claims: [{ ...GOOD.claims[0], assessment: "CONTRADICTED" }] };
  const falseTape = newTape(ITEM);
  await run(recordingFetch(providers([wrong]).base, falseTape));
  const unlooked = await answerFromTape(ITEM, falseTape, requestAnalysisAssessment);
  assert.deepEqual([unlooked.outcome, unlooked.notLookedAgain, unlooked.exhausted], ["FAKE", true, undefined]);
  // An open claim without a saved second search is open, not answered.
  const open = { ...GOOD, label: "UNSURE", claims: [{ ...GOOD.claims[0], assessment: "UNVERIFIED", evidence: [] }] };
  const openTape = newTape(ITEM);
  await run(recordingFetch(providers([open]).base, openTape));
  assert.equal((await answerFromTape(ITEM, openTape, requestAnalysisAssessment)).notSearchedAgain, true);
  // With one, the second round's answers are used.
  openTape.again = { language: "en", query: "Tashkent is the capital of Uzbekistan.", search: tape.search, judge: tape.judge };
  const searched = await answerFromTape(ITEM, openTape, requestAnalysisAssessment);
  assert.deepEqual([searched.outcome, searched.searchedAgain], ["REAL", "real"]);
});

test("the language table counts every asked claim once and does not hide a missing answer", () => {
  const items = ["uz", "ru"].flatMap((lang) => [1, 2, 3, 4, 5].map((n) => ({ id: `f${n}-${lang}`, lang, gold: "REAL", text: "x" })));
  const outcomes = ["REAL", "FAKE", "UNSURE", "UNAVAILABLE", "UNSURE"];
  const rows = items.filter((item) => item.lang === "uz").map((item, i) => ({ id: item.id, outcome: outcomes[i], ...(i === 4 ? { exhausted: true, searchedAgain: "no-answer" } : {}), ...(i === 1 ? { notLookedAgain: true } : {}) }));
  const [uz, ru] = languageTable(items, rows);
  assert.deepEqual([uz.n, uz.right, uz.wrong, uz.unsure, uz.none, uz.unknown, uz.notLookedAgain, uz.credits], [5, 1, 1, 1, 1, 1, 1, 1.2]);
  assert.equal(ru.n, 0);
  assert.match(formatLanguageTable([uz]), /1 \(20%.*\n.*1 claims: the recording holds no answer.*\n.*no saved second look/);
});
