// Scores the Tavily + Gemini check against data/eval/claims.v1.jsonl (author-written claims with a known answer).
//
//   node scripts/evaluate-claims.mjs score <recording.jsonl>        offline: no provider calls
//   node --env-file=.env.local --experimental-strip-types scripts/evaluate-claims.mjs record <out.jsonl> --limit N
//                                                                   live: one Tavily search + one Gemini call per claim
//
// A recording holds only {id, outcome, certainty, claims, ms, reason}: no claim text, no sources, no keys.
// `record` is resumable (ids already in <out.jsonl> are skipped) and refuses to run without --limit.
// The live path is the Uzbek production path (search, then Gemini). Russian and English checks in production
// also pass through the ML classifier, which this script does not call.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const CLAIMS_PATH = fileURLToPath(new URL("../data/eval/claims.v1.jsonl", import.meta.url));
const GOLD = new Set(["REAL", "FAKE", "UNSURE"]);
// The free Gemini tier allows about 15 requests a minute; a faster loop measures the quota, not the check.
const PACE_MS = 5_000;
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

export function score(items, records) {
  const byId = new Map();
  for (const record of records) {
    if (typeof record.id !== "string" || !OUTCOMES.has(record.outcome)) throw new Error(`recording: bad row ${JSON.stringify(record).slice(0, 80)}`);
    byId.set(record.id, record);
  }
  const strata = new Map();
  const bucket = (name) => {
    if (!strata.has(name)) strata.set(name, { n: 0, missing: 0, unavailable: 0, determinate: 0, correct: 0, flipped: 0, hedged: 0, unsureGold: 0, unsureCorrect: 0, claimedOnUnsure: 0, ms: [] });
    return strata.get(name);
  };
  for (const item of items) {
    for (const name of [stratumOf(item), "all"]) {
      const b = bucket(name);
      b.n++;
      const record = byId.get(item.id);
      if (!record) { b.missing++; continue; }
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
      else b.flipped++;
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
      flipped: { count: b.flipped, of: answered, ...wilson(b.flipped, answered) },
      unsureGold: { correct: b.unsureCorrect, of: b.unsureGold, confidentOnUnsure: b.claimedOnUnsure },
      latencyMs: { p50: quantile(ms, 0.5), p90: quantile(ms, 0.9), max: ms.length ? ms[ms.length - 1] : null },
    };
  }
  return out;
}

function pct(x) { return x === null ? "  n/a" : `${(x * 100).toFixed(0).padStart(3)}%`; }

export function format(result) {
  const rows = ["stratum   n  unavail  correct       hedged       flipped      unsure-ok  p50/p90 ms"];
  const names = Object.keys(result).sort((a, b) => (a === "all") - (b === "all") || a.localeCompare(b));
  for (const name of names) {
    const r = result[name];
    const cell = (m) => `${pct(m.rate)} ${m.count}/${m.of}`.padEnd(12);
    rows.push([
      name.padEnd(8), String(r.n).padStart(3), `${pct(r.unavailable.rate)} ${r.unavailable.count}`.padEnd(8),
      cell(r.correct), cell(r.hedged), cell(r.flipped),
      `${r.unsureGold.correct}/${r.unsureGold.of}`.padEnd(9), `${r.latencyMs.p50 ?? "-"}/${r.latencyMs.p90 ?? "-"}`,
    ].join("  "));
    if (r.missing) rows.push(`          (${r.missing} claims have no recorded answer)`);
  }
  rows.push("", "correct/hedged/flipped are shares of claims with a true/false answer that were answered.",
    "flipped = REAL given for a false claim or FAKE for a true one. Intervals are Wilson 95% and are wide at this size.");
  return rows.join("\n");
}

async function record(outPath, limit, perStratum = Infinity) {
  const { requestAnalysisAssessment } = await import("../lib/server/analysis-search.ts");
  const { DEFAULT_GEMINI_MODEL } = await import("../lib/server/gemini-review-core.ts");
  const tavilyApiKey = process.env.TAVILY_API_KEY?.trim();
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!tavilyApiKey || !geminiApiKey) throw new Error("TAVILY_API_KEY and GEMINI_API_KEY must be set in the environment.");
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const done = new Set(existsSync(outPath) ? parseJsonl(readFileSync(outPath, "utf8"), "recording").map((r) => r.id) : []);
  const taken = new Map();
  const todo = loadClaims().filter((item) => {
    if (done.has(item.id)) return false;
    const key = stratumOf(item);
    taken.set(key, (taken.get(key) ?? 0) + 1);
    return taken.get(key) <= perStratum;
  }).slice(0, limit);
  console.log(`Recording ${todo.length} claims (${done.size} already recorded): ${todo.length} Tavily credits, ${todo.length} Gemini calls, model ${model}.`);
  for (const item of todo) {
    const started = performance.now();
    const result = await requestAnalysisAssessment({
      text: item.text, locale: item.lang, inputLanguage: item.lang, tavilyApiKey, geminiApiKey, model, record: () => {},
    });
    const row = { id: item.id, ms: Math.round(performance.now() - started) };
    if (result.status === "complete") Object.assign(row, { outcome: result.label, certainty: result.certainty, claims: result.claims.length });
    else Object.assign(row, { outcome: "UNAVAILABLE", reason: result.reason });
    appendFileSync(outPath, `${JSON.stringify(row)}\n`);
    await new Promise((resolve) => setTimeout(resolve, PACE_MS));
    console.log(`${item.id} gold=${item.gold} got=${row.outcome} ${row.ms} ms`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, path, ...rest] = process.argv.slice(2);
  if (mode === "score" && path) {
    console.log(format(score(loadClaims(), parseJsonl(readFileSync(path, "utf8"), "recording"))));
  } else if (mode === "record" && path) {
    const at = rest.indexOf("--limit");
    const limit = at >= 0 ? Number(rest[at + 1]) : NaN;
    if (!Number.isInteger(limit) || limit < 1) { console.error("record needs --limit N (each claim costs one Tavily credit and one Gemini call)."); process.exit(1); }
    const per = rest.indexOf("--per-stratum");
    await record(path, limit, per >= 0 ? Number(rest[per + 1]) : Infinity);
  } else {
    console.error("usage: evaluate-claims.mjs score <recording.jsonl> | record <out.jsonl> --limit N [--per-stratum K]");
    process.exit(1);
  }
}
