// Scores the Tavily + Gemini check against data/eval/claims.v1.jsonl (author-written claims with a known answer).
//
//   node scripts/evaluate-claims.mjs score <recording.jsonl>        offline: no provider calls
//   node --env-file=.env.local --experimental-strip-types scripts/evaluate-claims.mjs record <out.jsonl> --limit N
//                                                                   live: one Tavily search + one Gemini call per claim
//
//   ... record <out.jsonl> --limit N --tape <tape.jsonl>             live, and keeps what the providers answered
//   node --experimental-strip-types scripts/evaluate-claims.mjs replay <tape.jsonl> <out.jsonl>
//                                                                   offline: the saved search results and the saved
//                                                                   Gemini answers go through today's code
//   node --env-file=.env.local --experimental-strip-types scripts/evaluate-claims.mjs replay <tape.jsonl> <out.jsonl> --judge --limit N
//                                                                   saved search results, Gemini really called:
//                                                                   no Tavily credit
//   node scripts/evaluate-claims.mjs compare <before.jsonl> <after.jsonl> --claims F
//                                                                   offline: the same claims before and after a change
//   node --experimental-strip-types scripts/evaluate-claims.mjs baseline [<tape.jsonl>] [--out F] [--before F]
//                                                                   offline: every saved development claim through
//                                                                   today's code, one table row per language
//
// Without --judge, --second-live or --again-live a replay is offline: any network call stops the run.
// Beside every <out.jsonl> stands <out>.meta.json: commit, model, options and fingerprints of the claims and the tape.
// A recording holds only {id, outcome, certainty, claims, ms, reason}: no claim text, no sources, no keys.
// A tape holds what the providers answered (other sites' text, raw model answers), never a request, so never a
// key. Keep tapes in data/eval/tapes/, which git ignores: they are not ours to publish.
// `record` is resumable (ids already in <out.jsonl> are skipped) and refuses to run without --limit.
// The live path is the site's own source check, the same in all three languages. See docs/EVALUATION.md.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { clusterInterval, compareRuns, factOf, formatComparison, formatLanguageTable, languageTable, loadSplits, takeSplit } from "./evaluation-report.mjs";

export const CLAIMS_PATH = fileURLToPath(new URL("../data/eval/claims.v1.jsonl", import.meta.url));
const FACTS_PATH = fileURLToPath(new URL("../data/eval/claims.v2.jsonl", import.meta.url));
const BASELINE_TAPE = fileURLToPath(new URL("../data/eval/tapes/baseline.tape.jsonl", import.meta.url));
const GOLD = new Set(["REAL", "FAKE", "UNSURE"]);
// The free Gemini tier allows about 15 requests a minute; a faster loop measures the quota, not the check.
const PACE_MS = 5_000;
// Wikipedia allows a client that names no contact 10 requests a minute. A check asks it 2 to 4 times.
const REFERENCE_PACE_MS = 6_500;
// The scoring model's free limit is 50,000 tokens a minute and one question is about 2,000.
const SECOND_PACE_MS = 3_000;
const OUTCOMES = new Set(["REAL", "FAKE", "UNSURE", "UNAVAILABLE"]);

export function parseJsonl(text, what) {
  return text.split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
    try { return JSON.parse(line); } catch { throw new Error(`${what}: line ${index + 1} is not JSON`); }
  });
}

export function loadClaims(text = readFileSync(CLAIMS_PATH, "utf8")) {
  const items = parseJsonl(text, "claims");
  const seen = new Set();
  for (const item of items) {
    if (typeof item.id !== "string" || seen.has(item.id)) throw new Error(`claims: bad or duplicate id ${item.id}`);
    seen.add(item.id);
    if (!GOLD.has(item.gold)) throw new Error(`claims: ${item.id} has gold ${item.gold}`);
    if (typeof item.text !== "string" || !item.text.trim()) throw new Error(`claims: ${item.id} has no text`);
    if (!["uz", "ru", "en"].includes(item.lang)) throw new Error(`claims: ${item.id} has lang ${item.lang}`);
  }
  return items;
}

export function stratumOf(item) {
  return item.lang === "uz" ? `uz-${item.script === "cyrillic" ? "cyrl" : "latn"}` : item.lang;
}

/** Wilson score interval, 95%. */
export function wilson(k, n) {
  if (!n) return { rate: null, low: null, high: null };
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { rate: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

export function score(items, records, { byTopic = false } = {}) {
  const byId = new Map();
  for (const record of records) {
    if (typeof record.id !== "string" || !OUTCOMES.has(record.outcome)) throw new Error(`recording: bad row ${JSON.stringify(record).slice(0, 80)}`);
    byId.set(record.id, record);
  }
  const strata = new Map();
  const bucket = (name) => {
    if (!strata.has(name)) strata.set(name, { n: 0, missing: 0, unavailable: 0, determinate: 0, correct: 0, flipped: 0, hedged: 0, falseReal: 0, falseFake: 0, unsureGold: 0, unsureCorrect: 0, claimedOnUnsure: 0, ms: [], rows: [] });
    return strata.get(name);
  };
  for (const item of items) {
    for (const name of [stratumOf(item), ...(byTopic && item.topic ? [`${item.lang} ${item.topic}`] : []), "all"]) {
      const b = bucket(name);
      b.n++;
      const record = byId.get(item.id);
      // A replay that ran out of saved answers has not answered the claim, whatever label came out.
      if (!record || record.exhausted) { b.missing++; continue; }
      if (item.gold !== "UNSURE") b.rows.push({ cluster: item.source ?? factOf(item.id), value: Number(record.outcome === item.gold) });
      if (record.outcome === "UNAVAILABLE") b.unavailable++;
      if (Number.isFinite(record.ms)) b.ms.push(record.ms);
      if (record.outcome === "UNAVAILABLE") continue;
      if (item.gold === "UNSURE") {
        b.unsureGold++;
        if (record.outcome === "UNSURE") b.unsureCorrect++; else b.claimedOnUnsure++;
        continue;
      }
      b.determinate++;
      if (record.outcome === item.gold) b.correct++;
      else if (record.outcome === "UNSURE") b.hedged++;
      else { b.flipped++; if (record.outcome === "REAL") b.falseReal++; else b.falseFake++; }
    }
  }
  const out = {};
  for (const [name, b] of strata) {
    const answered = b.determinate;
    const ms = b.ms.sort((x, y) => x - y);
    out[name] = {
      n: b.n, missing: b.missing,
      unavailable: { count: b.unavailable, ...wilson(b.unavailable, b.n - b.missing) },
      // Of the claims with a true/false answer that got an answer: right, hedged (UNSURE), flipped (REAL<->FAKE).
      correct: { count: b.correct, of: answered, ...wilson(b.correct, answered) },
      hedged: { count: b.hedged, of: answered, ...wilson(b.hedged, answered) },
      flipped: { count: b.flipped, of: answered, ...wilson(b.flipped, answered), falseReal: b.falseReal, falseFake: b.falseFake },
      // Of every claim with a true/false answer that was asked, "no answer" counted as not right.
      rightOfAll: { count: b.correct, of: b.rows.length, ...clusterInterval(b.rows) },
      unsureGold: { correct: b.unsureCorrect, of: b.unsureGold, confidentOnUnsure: b.claimedOnUnsure },
      latencyMs: { p50: quantile(ms, 0.5), p90: quantile(ms, 0.9), max: ms.length ? ms[ms.length - 1] : null },
    };
  }
  return out;
}

function pct(x) { return x === null ? "  n/a" : `${(x * 100).toFixed(0).padStart(3)}%`; }

export function format(result) {
  const rows = ["stratum          n  right of all (95%)         unavail   correct       hedged        flipped       unsure-ok  p50/p90 ms"];
  const names = Object.keys(result).sort((a, b) => (a === "all") - (b === "all") || a.localeCompare(b));
  for (const name of names) {
    const r = result[name];
    const cell = (m) => `${pct(m.rate)} ${m.count}/${m.of}`.padEnd(12);
    rows.push([
      name.padEnd(14), String(r.n).padStart(3), `${pct(r.rightOfAll.mean)} ${r.rightOfAll.count}/${r.rightOfAll.of} (${pct(r.rightOfAll.low).trim()}-${pct(r.rightOfAll.high).trim()})`.padEnd(25), `${pct(r.unavailable.rate)} ${r.unavailable.count}`.padEnd(8),
      cell(r.correct), cell(r.hedged), cell(r.flipped),
      `${r.unsureGold.correct}/${r.unsureGold.of}`.padEnd(9), `${r.latencyMs.p50 ?? "-"}/${r.latencyMs.p90 ?? "-"}`,
    ].join("  "));
    if (r.flipped.count) rows.push(`                (flipped: ${r.flipped.falseReal} false claims called true, ${r.flipped.falseFake} true claims called false)`);
    if (r.missing) rows.push(`                (${r.missing} claims have no recorded answer)`);
  }
  rows.push("", "correct/hedged/flipped are shares of claims with a true/false answer that were answered.",
    "right of all counts a claim without an answer as not right. Its interval draws whole source pages.",
    "flipped = REAL given for a false claim or FAKE for a true one. Intervals are Wilson 95% and are wide at this size.");
  return rows.join("\n");
}

const isSearch = (input) => String(input).startsWith("https://api.tavily.com/");
const isReference = (input) => /^https:\/\/[a-z-]+\.wikipedia\.org\//u.test(String(input));
const isSecond = (input) => String(input).startsWith("https://generativelanguage.googleapis.com/v1beta/decisions");
/** A tape made for one wording of a claim is not replayed for another. */
export const fingerprint = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);
export const newTape = (item) => ({ id: item.id, text: fingerprint(item.text), search: null, reference: null, judge: [] });

/** Keeps what each provider answered. The request is never kept, so no key and no prompt is. */
export function recordingFetch(base, tape) {
  return async (input, init) => {
    const response = await base(input, init);
    const saved = { status: response.status, body: await response.clone().text() };
    const wait = response.headers.get("retry-after");
    if (wait) saved.retryAfter = wait;
    // The encyclopedia is asked more than once for a claim. Each answer is kept under a fingerprint of its
    // address, so the address itself (the words of the claim) is not on the tape.
    if (isSearch(input)) tape.search = saved;
    else if (isReference(input)) (tape.reference ??= {})[fingerprint(String(input))] = saved;
    else if (isSecond(input)) (tape.second ??= []).push(saved);
    else tape.judge.push(saved);
    return response;
  };
}

function referenceAnswer(tape, input) {
  const kept = tape.reference;
  if (!kept) return null;
  // The first tapes kept one answer only: the search over the words of the text.
  if (typeof kept.status === "number") return new URL(String(input)).searchParams.has("gsrsearch") ? kept : null;
  return kept[fingerprint(String(input))] ?? null;
}

function saidAgain(saved) {
  const headers = { "content-type": "application/json", ...(saved.retryAfter ? { "retry-after": saved.retryAfter } : {}) };
  return new Response([204, 205, 304].includes(saved.status) ? null : saved.body, { status: saved.status, headers });
}

/**
 * Answers from a tape. With `live` only the search is replayed and Gemini is really called. Without it, an
 * answer the tape does not hold (today's code retried where the recorded run did not) is reported as
 * `exhausted` and as a provider error: it is never invented.
 */
export function replayFetch(tape, live = null, liveReference = null, freshReference = false, liveSecond = null) {
  let nextSecond = 0;
  const state = { exhausted: false, secondCalls: 0, secondRefused: false, liveCalls: 0, referenceCalls: 0, referenceRefused: false };
  let next = 0;
  const fetchImpl = async (input, init) => {
    if (isSearch(input)) return saidAgain(tape.search);
    // An encyclopedia answer the tape does not hold replays as "it gave nothing", unless it may be asked now.
    // With freshReference the tape's answers are set aside: this is how a change to the lookup is measured.
    if (isReference(input)) {
      const saved = freshReference ? null : referenceAnswer(tape, input);
      if (saved) return saidAgain(saved);
      if (!liveReference) return new Response("{}", { status: 503 });
      state.referenceCalls++;
      const response = await liveReference(input, init);
      if (response.status === 429) state.referenceRefused = true;
      return response;
    }
    // The scoring model is asked now when the run asks for it. Otherwise its saved answer is used, and a tape without
    // one says so: the judge's verdict then stands, which is not what the site would have shown.
    if (isSecond(input)) {
      const saved = liveSecond ? null : tape.second?.[nextSecond++];
      if (saved) return saidAgain(saved);
      if (!liveSecond) { state.exhausted = true; return new Response("{}", { status: 503 }); }
      state.secondCalls++;
      const response = await liveSecond(input, init);
      if (response.status === 429) state.secondRefused = true;
      return response;
    }
    if (live) { state.liveCalls++; return live(input, init); }
    const saved = tape.judge[next++];
    if (saved) return saidAgain(saved);
    state.exhausted = true;
    return new Response("{}", { status: 503, headers: { "content-type": "application/json" } });
  };
  return { fetchImpl, state };
}

/**
 * The second search of a check, in another language. Its answers stand on the tape under `again`, apart from the first
 * round, so that a run can keep the first round's saved answers and ask only the second one now.
 *   hand: the query is the claim's own wording in that language and the pages are the ones saved for it (no credit).
 *   live: what the tape lacks is really asked. Without `hand` that spends a search credit.
 */
export function secondRound({ language, hand = false, live = null, saved = null, translation = null, liveSecond = null, write }) {
  const kept = { language, hand, query: null, search: null, judge: [] };
  const old = live ? null : saved;
  const source = { search: hand ? translation?.tape?.search : old?.search, judge: old?.judge ?? [], second: old?.second };
  const asked = live ? recordingFetch(live, kept) : null;
  const { fetchImpl: answer, state } = replayFetch(source, asked, null, false, liveSecond ? recordingFetch(liveSecond, kept) : null);
  const round = { started: false, kept, state };
  const fetchImpl = async (input, init) => {
    if (!isSearch(input)) return answer(input, init);
    if (source.search) { kept.search = source.search; return answer(input, init); }
    if (asked) return asked(input, init);
    state.exhausted = true;
    return new Response("{}", { status: 503 });
  };
  const writeQuery = async (request) => {
    round.started = true;
    if (hand) kept.query = translation?.tape?.search ? translation.text : null;
    else if (live) kept.query = await write({ ...request, fetchImpl: live });
    else if (old) kept.query = old.query;
    else state.exhausted = true;
    return kept.query;
  };
  return { round, fetchImpl, writeQuery };
}

/** Counts what a run really asked of the providers, from their answers: calls, search credits and tokens. */
export function meteredFetch(base) {
  const spent = { searches: 0, credits: 0, gemini: 0, second: 0, reference: 0, tokensIn: 0, tokensOut: 0 };
  const fetchImpl = async (input, init) => {
    const kind = isSearch(input) ? "searches" : isReference(input) ? "reference" : isSecond(input) ? "second" : "gemini";
    spent[kind] += 1;
    const response = await base(input, init);
    if (kind === "reference") return response;
    const body = await response.clone().json().catch(() => null);
    // A search that says nothing about its price is counted as one credit when it was answered.
    if (kind === "searches") spent.credits += typeof body?.usage?.credits === "number" ? body.usage.credits : Number(response.ok);
    spent.tokensIn += body?.usageMetadata?.promptTokenCount ?? 0;
    spent.tokensOut += (body?.usageMetadata?.candidatesTokenCount ?? 0) + (body?.usageMetadata?.thoughtsTokenCount ?? 0);
    return response;
  };
  return { fetchImpl, spent };
}

const addUp = (total, spent) => { for (const key of Object.keys(spent)) total[key] = (total[key] ?? 0) + spent[key]; return total; };
const spentLine = (total) => `Asked of the providers: ${Object.entries(total).map(([key, value]) => `${key} ${value}`).join(", ") || "nothing"}.`;

/** A replay that is meant to be offline must not be able to reach anything, whatever the code under test does. */
export async function withoutNetwork(work) {
  const real = globalThis.fetch;
  let tried = 0;
  globalThis.fetch = async () => { tried += 1; throw new Error("offline replay: a network call was blocked"); };
  try {
    const result = await work();
    if (tried) throw new Error(`offline replay: ${tried} network calls were tried and blocked`);
    return result;
  } finally { globalThis.fetch = real; }
}

/**
 * What a run was made with, so that a number can be traced and two runs are compared knowingly. A run that is resumed
 * with other settings would mix two experiments in one file, so it is refused.
 */
export function writeMeta(outPath, settings, { commit = commitNow() } = {}) {
  const path = `${outPath.replace(/\.jsonl$/u, "")}.meta.json`;
  const meta = { ...settings, commit };
  if (existsSync(path)) {
    const before = JSON.parse(readFileSync(path, "utf8"));
    const changed = Object.keys(settings).filter((key) => key !== "limit" && JSON.stringify(before[key]) !== JSON.stringify(settings[key]));
    if (changed.length) throw new Error(`${path}: this file was started with another ${changed.join(", ")}. Use a new output file.`);
    if (before.commit !== commit) console.warn(`Warning: this file was started at commit ${before.commit} and is continued at ${commit}.`);
    return before;
  }
  writeFileSync(path, `${JSON.stringify({ ...meta, startedAt: new Date().toISOString() }, null, 1)}\n`);
  return meta;
}

function commitNow() {
  const git = (...args) => { try { return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
  return `${git("rev-parse", "--short", "HEAD") || "unknown"}${git("status", "--porcelain", "--", "src", "scripts") ? " with uncommitted changes" : ""}`;
}

/** The exam is spent once it has been looked at, so its facts are only asked for when the run says so. */
export function refuseExam(claims, allowed, places = loadSplits()) {
  const found = claims.filter((item) => places.get(factOf(item.id)) === "exam").length;
  if (found && !allowed) throw new Error(`${found} of these claims belong to the final exam. Use --split dev, or --exam for the one final run.`);
}

/**
 * A run shares its keys with the site. Two claims in a row refused for a used-up limit mean the next ones
 * would be refused too, and each try takes the site's own allowance: stop instead.
 */
export function limitWatch() {
  let refused = 0;
  return (row) => {
    refused = row.reason === "rate-limited" || row.reason === "search-rate-limited" ? refused + 1 : 0;
    return refused >= 2;
  };
}
const STOPPED = "Stopped: the provider refused two claims in a row for a used-up limit. Run the same command later; it resumes.";

function rowOf(item, result) {
  return result.status === "complete"
    ? { id: item.id, outcome: result.label, certainty: result.certainty, claims: result.claims.length }
    : { id: item.id, outcome: "UNAVAILABLE", reason: result.reason };
}

/**
 * One saved claim through today's whole check, exactly as far as its tape goes. What the tape lacks is named in the row:
 * a "false" the scoring model was never asked about, or an open claim nothing was searched for again.
 */
export async function answerFromTape(item, tape, check) {
  const again = tape.again ? secondRound({ language: tape.again.language, saved: tape.again }) : null;
  const { fetchImpl: firstRound, state } = replayFetch(tape);
  let secondSearch;
  const result = await check({
    text: item.text, locale: item.lang, inputLanguage: item.lang, tavilyApiKey: "replay-no-key", geminiApiKey: "replay-no-key", model: "replay",
    fetchImpl: (input, init) => (again?.round.started ? again.fetchImpl : firstRound)(input, init),
    record: (stage, outcome) => { if (stage === "second-search") secondSearch = outcome; },
    backupModel: "replay-backup", secondJudge: Boolean(tape.second),
    ...(again ? { secondSearch: { language: tape.again.language, model: "replay", reserveCredit: async () => "ok", writeQuery: again.writeQuery } } : {}),
  });
  const row = rowOf(item, result);
  if (state.exhausted || again?.round.state.exhausted) row.exhausted = true;
  if (secondSearch) row.searchedAgain = secondSearch;
  if (!tape.second && row.outcome === "FAKE") row.notLookedAgain = true;
  if (!tape.again && ["UNSURE", "UNAVAILABLE"].includes(row.outcome)) row.notSearchedAgain = true;
  return row;
}

async function baseline(tapePath, { out = null, before = null } = {}) {
  const { requestAnalysisAssessment } = await import("#src/modules/verification/server/check.ts");
  const claims = takeSplit(loadClaims(readFileSync(FACTS_PATH, "utf8")), "dev");
  const tapes = new Map(parseJsonl(readFileSync(tapePath, "utf8"), "tape").map((tape) => [tape.id, tape]));
  const usable = claims.filter((item) => tapes.get(item.id)?.text === fingerprint(item.text));
  const rows = [];
  for (const item of usable) rows.push(await answerFromTape(item, tapes.get(item.id), requestAnalysisAssessment));
  console.log(formatLanguageTable(languageTable(usable, rows)));
  if (out) writeFileSync(out, rows.map((row) => `${JSON.stringify(row)}\n`).join(""));
  if (before) console.log(`\n${formatComparison(compareRuns(usable, parseJsonl(readFileSync(before, "utf8"), "before"), rows))}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function replay(tapePath, outPath, { judge = false, limit = Infinity, claims = loadClaims(), saveTape = null, reference = false, freshReference = false, backup = false, second = false, secondLive = false, again = null, every = [] } = {}) {
  const { requestAnalysisAssessment } = await import("#src/modules/verification/server/check.ts");
  const { wikipediaProvider, referencePause } = await import("#src/modules/verification/infrastructure/wikipedia-search.ts");
  if (freshReference && !(judge && reference)) throw new Error("--fresh-reference needs --judge and --reference.");
  const { BACKUP_GEMINI_MODEL, DEFAULT_GEMINI_MODEL, GEMINI_PROMPT_VERSION } = await import("#src/modules/verification/domain/models.ts");
  const { nextLanguage } = await import("#src/modules/verification/application/second-search.ts");
  const { writeSearchQuery } = await import("#src/modules/verification/infrastructure/query-writer.ts");
  const { evidenceRoute } = await import("#src/modules/verification/application/evidence/route.ts");
  // New answers from the judge need new answers from the scoring model: the saved ones are about other verdicts.
  const askSecond = second && (judge || secondLive);
  const live = judge || askSecond || Boolean(again?.live);
  // Without --judge or --second-live nothing is called, so no key is even read.
  const geminiApiKey = live ? process.env.GEMINI_API_KEY?.trim() : "replay-no-key";
  if (!geminiApiKey) throw new Error("GEMINI_API_KEY must be set in the environment for --judge, --second-live and --again-live.");
  const tavilyApiKey = again?.live && !again.hand ? process.env.TAVILY_API_KEY?.trim() : "replay-no-key";
  if (!tavilyApiKey) throw new Error("TAVILY_API_KEY must be set in the environment for --again-live without --hand.");
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const tapes = new Map(parseJsonl(readFileSync(tapePath, "utf8"), "tape").map((tape) => [tape.id, tape]));
  const done = new Set(existsSync(outPath) ? parseJsonl(readFileSync(outPath, "utf8"), "recording").map((r) => r.id) : []);
  const usable = claims.filter((item) => tapes.get(item.id)?.search && tapes.get(item.id).text === fingerprint(item.text));
  const todo = usable.filter((item) => !done.has(item.id)).slice(0, limit);
  console.log(`Replaying ${todo.length} claims (${claims.length - usable.length} have no usable tape, ${done.size} already done): `
    + `${again?.live && !again.hand ? `up to ${todo.length}` : 0} Tavily credits, ${judge ? `up to ${todo.length * 2} Gemini calls, model ${model}` : "0 Gemini calls"}, ${askSecond ? "the scoring model asked now" : second ? "the scoring model from the tape" : "no scoring model"}`
    + `${again ? `, second search in ${again.language}${again.hand ? " with the claim's own translation" : ""}${again.live ? ", asked now" : " from the tape"}` : ""}.`);
  writeMeta(outPath, { mode: "replay", offline: !live, again, model: judge ? model : "from the tape", prompt: GEMINI_PROMPT_VERSION, judge, second, secondLive: askSecond, backup, reference, freshReference,
    claims: fingerprint(claims.map((item) => `${item.id} ${item.text} ${item.gold}`).join("\n")), tape: fingerprint(readFileSync(tapePath, "utf8")) });
  const total = {};
  const limitReached = limitWatch();
  let refusals = 0;
  for (let at = 0; at < todo.length; at += 1) {
    const item = todo[at];
    // With --judge the new answers can be kept too: the same search results, today's Gemini answers.
    const saved = tapes.get(item.id);
    const kept = live && saveTape ? { ...saved, ...(judge ? { judge: [] } : {}), ...(askSecond ? { second: [] } : {}), ...(freshReference ? { reference: null } : {}) } : null;
    const meter = meteredFetch((input, init) => fetch(input, init));
    const asked = kept ? recordingFetch(meter.fetchImpl, kept) : meter.fetchImpl;
    // The encyclopedia is free and needs no key, so with --judge a tape that lacks its answer may ask it now.
    const nextLang = again?.language === "auto" ? nextLanguage(item.lang, evidenceRoute(item.text, new Date().toISOString().slice(0, 10)).scope) : again?.language;
    const translated = again?.hand ? claims.concat(every).find((other) => other.lang === nextLang && factOf(other.id) === factOf(item.id) && other.id !== item.id) : null;
    const next = again ? secondRound({ ...again, language: nextLang, live: again.live ? meter.fetchImpl : null, saved: saved.again, write: writeSearchQuery,
      translation: translated ? { text: translated.text, tape: tapes.get(translated.id) } : null, liveSecond: again.live && second ? meter.fetchImpl : null }) : null;
    const { fetchImpl: firstRound, state } = replayFetch(saved, judge ? asked : null, judge && reference ? asked : null, freshReference, askSecond ? asked : null);
    const fetchImpl = (input, init) => (next?.round.started ? next.fetchImpl : firstRound)(input, init);
    let secondOutcome;
    const result = await requestAnalysisAssessment({
      text: item.text, locale: item.lang, inputLanguage: item.lang, tavilyApiKey, geminiApiKey, model, fetchImpl,
      record: (stage, outcome) => { if (stage === "second-search") secondOutcome = outcome; },
      ...(next ? { secondSearch: { language: nextLang, model: BACKUP_GEMINI_MODEL, reserveCredit: async () => "ok", writeQuery: next.writeQuery } } : {}),
      ...(reference ? { providers: [wikipediaProvider] } : {}),
      ...(backup ? { backupModel: BACKUP_GEMINI_MODEL } : {}),
      secondJudge: second,
      compareEvents: process.argv.includes("--events"),
    });
    const row = rowOf(item, result);
    if (state.exhausted || next?.round.state.exhausted) row.exhausted = true;
    if (secondOutcome) row.again = secondOutcome;
    if (kept && next?.round.started) kept.again = next.round.kept;
    if (live) { row.spent = meter.spent; addUp(total, meter.spent); }
    // An answer given while the encyclopedia refused the lookup is not the answer being measured: the claim
    // is asked again after the wait the encyclopedia named, a few times at most.
    if (state.referenceRefused) {
      if (++refusals > 5) { console.log("Stopped: the encyclopedia keeps refusing. Run the same command later; it resumes."); return; }
      await sleep(Math.max(REFERENCE_PACE_MS, referencePause.until - Date.now() + 1_000));
      at -= 1;
      continue;
    }
    // A refused second look leaves the judge's verdict as it was, which is not the answer being measured.
    if (state.secondRefused || next?.round.state.secondRefused) {
      if (++refusals > 5) { console.log("Stopped: the scoring model keeps refusing. Run the same command later; it resumes."); return; }
      await sleep(SECOND_PACE_MS * 7);
      at -= 1;
      continue;
    }
    // A refusal is not an answer: it is not written, so the claim is asked again when the run resumes.
    if (judge && limitReached(row)) { console.log(STOPPED); return; }
    if (judge && row.reason === "rate-limited") { await sleep(PACE_MS * 6); continue; }
    if (kept) appendFileSync(saveTape, `${JSON.stringify(kept)}\n`);
    appendFileSync(outPath, `${JSON.stringify(row)}\n`);
    console.log(`${item.id} gold=${item.gold} got=${row.outcome}${row.exhausted ? " (tape had no further answer)" : ""}`);
    await sleep(Math.max(judge || (again?.live && next.round.started) ? PACE_MS : 0, (next?.round.state.secondCalls ?? 0) * SECOND_PACE_MS, state.referenceCalls * REFERENCE_PACE_MS, state.secondCalls * SECOND_PACE_MS));
  }
  console.log(spentLine(total));
}

async function record(outPath, limit, perStratum = Infinity, tapePath = null, claims = loadClaims(), reference = false, backup = false, second = false) {
  const { requestAnalysisAssessment } = await import("#src/modules/verification/server/check.ts");
  const { wikipediaProvider } = await import("#src/modules/verification/infrastructure/wikipedia-search.ts");
  const { BACKUP_GEMINI_MODEL, DEFAULT_GEMINI_MODEL, GEMINI_PROMPT_VERSION } = await import("#src/modules/verification/domain/models.ts");
  const tavilyApiKey = process.env.TAVILY_API_KEY?.trim();
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!tavilyApiKey || !geminiApiKey) throw new Error("TAVILY_API_KEY and GEMINI_API_KEY must be set in the environment.");
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const done = new Set(existsSync(outPath) ? parseJsonl(readFileSync(outPath, "utf8"), "recording").map((r) => r.id) : []);
  const taken = new Map();
  const todo = claims.filter((item) => {
    if (done.has(item.id)) return false;
    const key = stratumOf(item);
    taken.set(key, (taken.get(key) ?? 0) + 1);
    return taken.get(key) <= perStratum;
  }).slice(0, limit);
  console.log(`Recording ${todo.length} claims (${done.size} already recorded): at least ${todo.length} Tavily credits and ${todo.length} Gemini calls, model ${model}.`);
  writeMeta(outPath, { mode: "record", offline: false, model, prompt: GEMINI_PROMPT_VERSION, second, backup, reference,
    claims: fingerprint(claims.map((item) => `${item.id} ${item.text} ${item.gold}`).join("\n")) });
  const total = {};
  const limitReached = limitWatch();
  for (const item of todo) {
    const started = performance.now();
    const tape = newTape(item);
    const lookups = { asked: 0, refused: false };
    const meter = meteredFetch((input, init) => fetch(input, init));
    const counted = async (input, init) => {
      const response = await meter.fetchImpl(input, init);
      if (isReference(input)) { lookups.asked++; if (response.status === 429) lookups.refused = true; }
      return response;
    };
    const result = await requestAnalysisAssessment({
      text: item.text, locale: item.lang, inputLanguage: item.lang, tavilyApiKey, geminiApiKey, model, record: () => {},
      fetchImpl: tapePath ? recordingFetch(counted, tape) : counted,
      ...(reference ? { providers: [wikipediaProvider] } : {}),
      ...(backup ? { backupModel: BACKUP_GEMINI_MODEL } : {}),
      secondJudge: second,
    });
    const row = { ...rowOf(item, result), ms: Math.round(performance.now() - started), spent: meter.spent };
    addUp(total, meter.spent);
    // The search credit is spent, so the row is kept, but marked: its lookup must be replayed with --fresh-reference.
    if (lookups.refused) row.referenceRefused = true;
    if (limitReached(row)) { console.log(STOPPED); return; }
    // The tape first: an answer row without its tape would be skipped on resume and never be replayable.
    if (tapePath) appendFileSync(tapePath, `${JSON.stringify(tape)}\n`);
    appendFileSync(outPath, `${JSON.stringify(row)}\n`);
    console.log(`${item.id} gold=${item.gold} got=${row.outcome} ${row.ms} ms`);
    await sleep(Math.max(PACE_MS, lookups.asked * REFERENCE_PACE_MS));
  }
  console.log(spentLine(total));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, path, ...rest] = process.argv.slice(2);
  const option = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  // Another claim file (a larger Uzbek set, post-shaped rows) is scored the same way.
  const every = option("--claims") ? loadClaims(readFileSync(option("--claims"), "utf8")) : loadClaims();
  const inSplit = option("--split") ? takeSplit(every, option("--split")) : every;
  const claims = option("--lang") ? inSplit.filter((item) => item.lang === option("--lang")) : inSplit;
  const limit = option("--limit") === undefined ? NaN : Number(option("--limit"));
  const hasLimit = Number.isInteger(limit) && limit >= 1;
  if (mode === "score" && path) {
    console.log(format(score(claims, parseJsonl(readFileSync(path, "utf8"), "recording"), { byTopic: rest.includes("--by-topic") })));
  } else if (mode === "compare" && path && rest[0] && !rest[0].startsWith("--")) {
    console.log(formatComparison(compareRuns(claims, parseJsonl(readFileSync(path, "utf8"), "before"), parseJsonl(readFileSync(rest[0], "utf8"), "after"))));
  } else if (mode === "baseline") {
    const flags = process.argv.slice(3);
    const flag = (name) => (flags.includes(name) ? flags[flags.indexOf(name) + 1] : null);
    await withoutNetwork(() => baseline(path && !path.startsWith("--") ? path : BASELINE_TAPE, { out: flag("--out"), before: flag("--before") }));
  } else if (mode === "record" && path) {
    if (!hasLimit) { console.error("record needs --limit N (each claim costs one Tavily credit and one Gemini call)."); process.exit(1); }
    refuseExam(claims, rest.includes("--exam"));
    await record(path, limit, option("--per-stratum") === undefined ? Infinity : Number(option("--per-stratum")), option("--tape") ?? null, claims, rest.includes("--reference"), rest.includes("--backup"), rest.includes("--second"));
  } else if (mode === "replay" && path && rest[0] && !rest[0].startsWith("--")) {
    const judge = rest.includes("--judge");
    if (judge && !hasLimit) { console.error("replay --judge needs --limit N (each claim costs up to two Gemini calls)."); process.exit(1); }
    const language = option("--again");
    if (language !== undefined && !["uz", "ru", "en", "auto"].includes(language)) { console.error("--again is uz, ru, en or auto."); process.exit(1); }
    const again = language ? { language, hand: rest.includes("--hand"), live: rest.includes("--again-live") } : null;
    if (again?.live && !hasLimit) { console.error("--again-live needs --limit N (each claim may cost a Tavily credit)."); process.exit(1); }
    const secondLive = rest.includes("--second") && rest.includes("--second-live");
    if (secondLive && !hasLimit) { console.error("--second-live needs --limit N (each \"false\" answer costs one call of the scoring model)."); process.exit(1); }
    if (judge || again?.live || secondLive) refuseExam(claims, rest.includes("--exam"));
    const run = () => replay(path, rest[0], { judge, limit: hasLimit ? limit : Infinity, claims, saveTape: option("--tape") ?? null, reference: rest.includes("--reference"), freshReference: rest.includes("--fresh-reference"), backup: rest.includes("--backup"), second: rest.includes("--second"), secondLive: rest.includes("--second-live"), again, every });
    await (judge || again?.live || secondLive ? run() : withoutNetwork(run));
  } else {
    console.error("usage: evaluate-claims.mjs score <recording.jsonl> [--claims F] [--by-topic]\n"
      + "     | compare <before.jsonl> <after.jsonl> [--claims F]\n"
      + "     | baseline [<tape.jsonl>] [--out F] [--before F]\n"
      + "     | record <out.jsonl> --limit N [--per-stratum K] [--tape <tape.jsonl>] [--claims F] [--reference]\n"
      + "     | replay <tape.jsonl> <out.jsonl> [--judge --limit N [--tape <new-tape.jsonl>]] [--claims F] [--reference [--fresh-reference]]\n"
      + "--backup asks the backup model when the main one refuses or is down, as the site does (record and replay).\n"
      + "--second looks again at each \"false\" answer, as the site does. record and --judge ask the scoring model; a replay\n"
      + "uses its saved answers, or asks it now with --second-live.\n"
      + "--again uz|ru|en|auto searches once more in that language (auto: the one the site would take) when the first round\n"
      + "gave no verdict. A replay uses the tape's\n"
      + "saved second round, or asks it now with --again-live (up to one credit a claim), or with --hand uses the claim's own\n"
      + "translation and the pages saved for it (no credit).\n"
      + "--split dev|exam and --lang uz|ru|en choose claims. Exam claims also need --exam.\n"
      + "--reference also asks Uzbek Wikipedia for Uzbek claims (free, no key).\n"
      + "--events asks the judge to compare events part by part and to name outdated and misleading claims (with --judge).\n"
      + "--fresh-reference sets the tape's Wikipedia answers aside and asks again (with --judge).");
    process.exit(1);
  }
}
