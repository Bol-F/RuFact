import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { checkLedger, PROFILE_CREDITS } from "#src/modules/verification/application/credit-ledger.ts";
import { createCircuit } from "#src/modules/verification/application/circuit.ts";
import { askProviders } from "#src/modules/verification/application/evidence/provider.ts";
import { BACKUP_GEMINI_MODEL, DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";

// Deterministic fixtures only: fetch is replaced and the clock is moved by hand, so nothing is contacted or waited for.
const CLAIM = "Toshkentda yangi metro bekati ochildi.";
const PAGE = { title: "Metro", url: "https://kun.uz/metro", content: "Bugun Toshkentda yangi metro bekati ochildi va yo‘lovchilarni qabul qildi." };
const claim = (assessment) => ({ quote: CLAIM, kind: "FACTUAL", assessment, explanation: "Manbalarda bu haqda yozilgan.", evidence: assessment === "SUPPORTED" ? [{ sourceId: "source-1", quote: PAGE.content }] : [], correction: null });
const answer = (assessment = "SUPPORTED") => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
  label: "REAL", certainty: "high", coverage: "complete", explanation: "Manbalarda bu haqda yozilgan.", warningSigns: [], claims: [claim(assessment)] }) }] } }] });
const failing = (status) => () => new Response("{}", { status });

/** Checks that share one circuit, as the checks of one running instance do. */
function site({ search = () => Response.json({ query: CLAIM, results: [PAGE] }), judge = { main: () => answer(), backup: () => answer() }, circuit, ...options } = {}) {
  const calls = { tavily: 0, main: 0, backup: 0, credits: 0 }, seen = [];
  const state = { search, judge };
  const check = (more = {}) => requestAnalysisAssessment({
    text: CLAIM, locale: "uz", inputLanguage: "uz", tavilyApiKey: "tvly-test-only", geminiApiKey: "gemini-test-only", model: DEFAULT_GEMINI_MODEL, backupModel: BACKUP_GEMINI_MODEL,
    record: (stage, outcome) => seen.push(`${stage}:${outcome}`), circuit, reserveCredit: async () => { calls.credits += 1; return "ok"; }, ...options, ...more,
    fetchImpl: async (url) => {
      if (String(url).includes("tavily")) { calls.tavily += 1; return state.search(); }
      const which = String(url).includes(DEFAULT_GEMINI_MODEL) ? "main" : "backup";
      calls[which] += 1;
      return state.judge[which]();
    },
  });
  return { check, calls, seen, state };
}

test("a check never passes its own ceiling, even when two searches ask at once", async () => {
  for (const [profile, ceiling] of Object.entries(PROFILE_CREDITS)) {
    const asked = [];
    const ledger = checkLedger(profile, { first: async () => { asked.push("first"); return "ok"; }, further: async () => { asked.push("further"); return "ok"; } });
    const answers = await Promise.all(Array.from({ length: 5 }, () => ledger.reserve()));
    assert.equal(answers.filter(decision => decision === "ok").length, ceiling, profile);
    assert.deepEqual(asked, ["first", "further"].slice(0, ceiling), "Only the first search was already counted by the caller");
  }
});

test("a refused or broken credit source stops the search and is not asked for more than the check may take", async () => {
  const refused = checkLedger("standard", { first: async () => "used-up", further: async () => assert.fail("one credit only") });
  assert.deepEqual([await refused.reserve(), await refused.reserve()], ["used-up", "used-up"]);
  const broken = checkLedger("deep", { first: async () => { throw new Error("redis down"); }, further: async () => "ok" });
  assert.equal(await broken.reserve(), "unavailable");
  const { check, calls } = site();
  const none = checkLedger("fast", { first: async () => "ok", further: async () => "ok" });
  assert.equal((await check({ reserveCredit: none.reserve })).reason, "search-rate-limited");
  assert.equal(calls.tavily, 0);
});

test("a second search takes the second credit of the same ledger, and a standard check has none", async () => {
  for (const [profile, searches] of [["deep", 2], ["standard", 1]]) {
    const { check, calls } = site({ judge: { main: () => answer("UNVERIFIED"), backup: () => answer("UNVERIFIED") } });
    const taken = [];
    const ledger = checkLedger(profile, { first: async () => { taken.push("month"); return "ok"; }, further: async () => { taken.push("day and month"); return "ok"; } });
    await check({ reserveCredit: ledger.reserve, secondSearch: { model: "writer", reserveCredit: ledger.reserve, writeQuery: async () => "A new metro station opened in Tashkent." } });
    assert.equal(calls.tavily, searches, profile);
    assert.deepEqual(taken, ["month", "day and month"].slice(0, searches));
  }
});

test("three failures in a row pause a service, one try follows the pause, and a success clears it", () => {
  let now = 0;
  const circuit = createCircuit(() => now);
  for (let i = 0; i < 2; i += 1) { circuit.report("a", false); assert.ok(circuit.allows("a")); }
  circuit.report("a", false);
  assert.equal(circuit.allows("a"), false);
  assert.ok(circuit.allows("b"), "Another service is not affected");
  now += 60_000;
  assert.deepEqual([circuit.allows("a"), circuit.allows("a"), circuit.allows("a")], [true, false, false], "One request tries, the others keep away");
  circuit.report("a", false);
  assert.equal(circuit.allows("a"), false, "Still down: another pause");
  now += 60_000;
  assert.ok(circuit.allows("a"));
  circuit.report("a", true);
  assert.ok(circuit.allows("a") && circuit.allows("a"));
  // Failures hours apart are not an outage.
  for (let i = 0; i < 5; i += 1) { circuit.report("c", false); now += 6 * 60_000; }
  assert.ok(circuit.allows("c"));
});

test("a search service that is down is left alone, no credit is taken for it, and it is never shown as missing evidence", async () => {
  let now = 0;
  const { check, calls, seen, state } = site({ circuit: createCircuit(() => now), search: failing(503) });
  for (let i = 0; i < 3; i += 1) assert.equal((await check()).reason, "search-error");
  assert.deepEqual([calls.tavily, calls.credits], [3, 3]);
  assert.equal((await check()).reason, "search-error");
  assert.deepEqual([calls.tavily, calls.credits], [3, 3]);
  assert.equal(seen.at(-1), "search:paused");
  now += 60_000;
  state.search = () => Response.json({ query: CLAIM, results: [PAGE] });
  assert.equal((await check()).label, "REAL");
  assert.equal((await check()).label, "REAL");
});

test("a query the search refuses, an empty result and a visitor who left do not pause it for everybody", async () => {
  const circuit = createCircuit(() => 0);
  for (const search of [failing(400), () => Response.json({ query: CLAIM, results: [] })]) {
    const { check, calls } = site({ circuit, search });
    for (let i = 0; i < 5; i += 1) await check();
    assert.equal(calls.tavily, 5);
  }
  const { check } = site({ circuit, search: () => { throw new Error("aborted"); } });
  for (let i = 0; i < 5; i += 1) {
    const left = new AbortController();
    await check({ signal: left.signal, reserveCredit: async () => { left.abort(); return "ok"; } });
  }
  assert.ok(circuit.allows("tavily"));
});

test("while the main model is down the backup answers at once, and without a backup the main one is still asked", async () => {
  const { check, calls } = site({ circuit: createCircuit(() => 0), judge: { main: failing(429), backup: () => answer() } });
  for (let i = 0; i < 5; i += 1) assert.equal((await check()).label, "REAL");
  assert.deepEqual([calls.main, calls.backup], [3, 5]);
  const alone = site({ circuit: createCircuit(() => 0), backupModel: undefined, judge: { main: failing(429), backup: () => assert.fail("no backup") } });
  for (let i = 0; i < 5; i += 1) assert.equal((await alone.check()).reason, "rate-limited");
  assert.equal(alone.calls.main, 5);
});

test("a request the model refuses for its own content pauses nothing for the next visitor", async () => {
  for (const [status, open] of [[400, true], [404, true], [413, true], [408, false], [429, false], [500, false], [503, false]]) {
    const circuit = createCircuit(() => 0);
    const { check } = site({ circuit, judge: { main: failing(status), backup: failing(status) } });
    for (let i = 0; i < 4; i += 1) assert.equal((await check()).status, "unavailable");
    assert.deepEqual([circuit.allows(DEFAULT_GEMINI_MODEL), circuit.allows(BACKUP_GEMINI_MODEL)], [open, open], String(status));
  }
});

test("a paused table is reported as not read, and only to a question that needs it", async () => {
  const circuit = createCircuit(() => 0);
  const question = { text: "x", language: "uz" };
  let asked = 0;
  const table = (concerned = true, finding = { status: "failed", reason: "timeout" }) => ({ id: "cbu-rate", role: "official", concerns: () => concerned, find: () => concerned ? (asked += 1, Promise.resolve(finding)) : null });
  for (let i = 0; i < 3; i += 1) await askProviders([table()], question, circuit);
  const paused = await askProviders([table()], question, circuit);
  assert.deepEqual([paused.failed, paused.outcomes, asked], [["cbu-rate"], [{ id: "cbu-rate", outcome: "paused" }], 3]);
  assert.deepEqual((await askProviders([table(false)], question, circuit)).outcomes, []);
  // A page that cannot be read may be about this one question.
  const other = createCircuit(() => 0);
  for (let i = 0; i < 5; i += 1) await askProviders([table(true, { status: "failed", reason: "unreadable" })], question, other);
  assert.ok(other.allows("cbu-rate"));
});
