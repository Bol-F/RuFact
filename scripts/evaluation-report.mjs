// Pure helpers for scripts/evaluate-claims.mjs: which claims may be used for what, how two runs are compared, and how
// wide an interval has to be when several claims come from one page. Nothing here calls a provider or reads a key.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const SPLITS_PATH = fileURLToPath(new URL("../data/eval/splits.v2.json", import.meta.url));
const RESAMPLES = 2_000;

/** "v2-u072-uz" and "v2-u072-ru" are one fact asked in two languages. */
export const factOf = (id) => id.replace(/-(?:uz|ru|en)$/u, "");

export function loadSplits(text = readFileSync(SPLITS_PATH, "utf8")) {
  const splits = JSON.parse(text);
  const place = new Map();
  for (const [name, facts] of [["dev", splits.dev], ["exam", splits.exam], ["excluded", Object.keys(splits.excluded)]]) {
    for (const fact of facts) {
      if (place.has(fact)) throw new Error(`splits: ${fact} is in ${place.get(fact)} and in ${name}`);
      place.set(fact, name);
    }
  }
  return place;
}

/** Keeps the claims of one part. The exam is for one last run, so it has to be asked for by name. */
export function takeSplit(claims, name, places = loadSplits()) {
  if (!["dev", "exam"].includes(name)) throw new Error("--split is dev or exam");
  return claims.filter((item) => places.get(factOf(item.id)) === name);
}

/** right, wrong, unsure or unavailable. Null for a claim that has no recorded answer. */
export function verdictOf(item, record) {
  if (!record || record.exhausted) return null;
  if (record.outcome === "UNAVAILABLE") return "unavailable";
  if (record.outcome === item.gold) return "right";
  return record.outcome === "UNSURE" ? "unsure" : "wrong";
}

function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * 95% interval for a mean when claims that share a source page are not independent: whole pages are drawn, not claims.
 * `rows` is [{ cluster, value }]. The same rows always give the same interval.
 */
export function clusterInterval(rows, seed = 1) {
  if (!rows.length) return { mean: null, low: null, high: null, clusters: 0 };
  const groups = [...Map.groupBy(rows, (row) => row.cluster).values()].map((group) => ({ n: group.length, sum: group.reduce((a, row) => a + row.value, 0) }));
  const random = randomFrom(seed);
  const means = [];
  for (let i = 0; i < RESAMPLES; i += 1) {
    let n = 0, sum = 0;
    for (let j = 0; j < groups.length; j += 1) {
      const group = groups[Math.floor(random() * groups.length)];
      n += group.n; sum += group.sum;
    }
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  return { mean: rows.reduce((a, row) => a + row.value, 0) / rows.length, low: means[Math.floor(RESAMPLES * 0.025)], high: means[Math.floor(RESAMPLES * 0.975)], clusters: groups.length };
}

/** Two-sided exact sign test on the claims whose answer became right or stopped being right. */
export function signTest(better, worse) {
  const n = better + worse;
  if (!n) return 1;
  let term = 0.5 ** n, tail = 0;
  for (let k = 0; k <= Math.min(better, worse); k += 1) {
    tail += term;
    term = (term * (n - k)) / (k + 1);
  }
  return Math.min(1, 2 * tail);
}

/**
 * The same claims before and after a change. A change may ship only when the newly wrong answers do not outnumber the
 * newly right ones, so both are listed by claim. Claims either run lacks are counted, not guessed.
 */
export function compareRuns(items, before, after) {
  const a = new Map(before.map((row) => [row.id, row])), b = new Map(after.map((row) => [row.id, row]));
  const groups = new Map();
  for (const item of items) {
    const was = verdictOf(item, a.get(item.id)), is = verdictOf(item, b.get(item.id));
    if (!a.has(item.id) && !b.has(item.id)) continue;
    for (const name of [item.lang, `${item.lang} ${item.topic ?? "no topic"}`, "all"]) {
      if (!groups.has(name)) groups.set(name, { n: 0, missing: 0, before: { right: 0, wrong: 0, unsure: 0, unavailable: 0 }, after: { right: 0, wrong: 0, unsure: 0, unavailable: 0 }, newlyRight: [], noLongerRight: [], newlyWrong: [], noLongerWrong: [], rows: [] });
      const group = groups.get(name);
      if (was === null || is === null) { group.missing += 1; continue; }
      group.n += 1; group.before[was] += 1; group.after[is] += 1;
      if (is === "right" && was !== "right") group.newlyRight.push(item.id);
      if (was === "right" && is !== "right") group.noLongerRight.push(item.id);
      if (is === "wrong" && was !== "wrong") group.newlyWrong.push(item.id);
      if (was === "wrong" && is !== "wrong") group.noLongerWrong.push(item.id);
      group.rows.push({ cluster: item.source ?? factOf(item.id), value: Number(is === "right") - Number(was === "right") });
    }
  }
  return Object.fromEntries([...groups].map(([name, { rows, ...group }]) => [name, { ...group, change: clusterInterval(rows), p: signTest(group.newlyRight.length, group.noLongerRight.length) }]));
}

const share = (value) => (value === null ? "n/a" : `${value > 0 ? "+" : ""}${(value * 100).toFixed(0)}`);

export function formatComparison(result) {
  const lines = ["group              n   right         wrong     unsure      no answer  change in right, points (95%)   p"];
  const names = Object.keys(result).sort((x, y) => (x === "all") - (y === "all") || x.localeCompare(y));
  for (const name of names) {
    const r = result[name];
    const pair = (key) => `${r.before[key]} -> ${r.after[key]}`;
    lines.push([name.padEnd(16), String(r.n).padStart(3), pair("right").padEnd(12), pair("wrong").padEnd(8), pair("unsure").padEnd(10), pair("unavailable").padEnd(9),
      `${share(r.change.mean)} (${share(r.change.low)} to ${share(r.change.high)})`.padEnd(30), r.p.toFixed(3)].join("  "));
    if (r.missing) lines.push(`                 (${r.missing} claims lack an answer in one of the runs and are left out)`);
  }
  const all = result.all;
  if (all) {
    for (const [title, key] of [["Newly right", "newlyRight"], ["No longer right", "noLongerRight"], ["Newly wrong", "newlyWrong"], ["No longer wrong", "noLongerWrong"]]) lines.push(`${title} (${all[key].length}): ${all[key].join(", ") || "none"}`);
    lines.push(all.newlyWrong.length > all.newlyRight.length ? "Release rule: FAILS, more newly wrong than newly right answers." : "Release rule: holds, newly wrong answers do not outnumber newly right ones.");
  }
  lines.push("Intervals draw whole source pages, because claims from one page are not independent.");
  return lines.join("\n");
}

/**
 * One row per language: right, wrong, unsure, no answer, and what the saved recording could not tell. `credits` is what
 * the site would have spent: one search for each claim and one more for each second search.
 */
export function languageTable(items, rows) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return [...Map.groupBy(items, (item) => item.lang)].map(([lang, group]) => {
    const found = group.map((item) => ({ item, row: byId.get(item.id) })).filter(({ row }) => row);
    const known = found.map(({ item, row }) => ({ item, verdict: verdictOf(item, row) }));
    const count = (name) => known.filter(({ verdict }) => verdict === name).length;
    const interval = clusterInterval(known.map(({ item, verdict }) => ({ cluster: item.source ?? factOf(item.id), value: Number(verdict === "right") })));
    return {
      lang, n: found.length, right: count("right"), wrong: count("wrong"), unsure: count("unsure"), none: count("unavailable"), unknown: count(null),
      low: interval.low, high: interval.high, notLookedAgain: found.filter(({ row }) => row.notLookedAgain).length,
      notSearchedAgain: found.filter(({ row }) => row.notSearchedAgain).length,
      credits: found.length ? found.reduce((sum, { row }) => sum + 1 + Number(Boolean(row.searchedAgain)), 0) / found.length : null,
    };
  });
}

export function formatLanguageTable(table) {
  const share = (x) => `${Math.round(x * 100)}%`;
  const lines = ["lang  claims  right               wrong  unsure  no answer  credits per check"];
  for (const row of table) {
    lines.push([row.lang.padEnd(4), String(row.n).padStart(6), `${row.right} (${share(row.right / row.n)}, ${share(row.low)}-${share(row.high)})`.padEnd(18), String(row.wrong).padStart(5),
      String(row.unsure).padStart(6), String(row.none).padStart(9), row.credits.toFixed(2).padStart(8)].join("  "));
    if (row.unknown) lines.push(`      ${row.unknown} claims: the recording holds no answer for a step the code now takes`);
    if (row.notLookedAgain) lines.push(`      ${row.notLookedAgain} "false" verdicts have no saved second look: the site may still withdraw them`);
    if (row.notSearchedAgain) lines.push(`      ${row.notSearchedAgain} claims without a verdict have no saved second search`);
  }
  return lines.join("\n");
}
