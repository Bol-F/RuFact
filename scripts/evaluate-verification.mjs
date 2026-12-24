// Offline reports from independently labeled outcomes. No input text, registry data or provider calls.
import { readFileSync, realpathSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CLAIM_VERDICTS, HEADLINES } from "#src/modules/verification/domain/contract.ts";

const STRATA = ["uz-latn", "uz-cyrl", "uz-mixed", "en", "ru"];
const MAX_ROWS = 100_000;
const ALPHA = 0.05;
const FIELDS = new Set([
  "eventId", "unit", "stratum", "gold", "candidate", "baseline", "parity",
  "official", "primaryRecovered", "speakerCorrect", "latencyMs", "credits",
]);

// Binomial P(X <= k), for p >= k/n. Work relative to the largest term of the left tail (at k).
// This avoids factorial overflow and does not depend on (1 - p)^n being representable.
function logChoose(n, k) {
  let value = 0;
  for (let i = 1; i <= Math.min(k, n - k); i++) value += Math.log((n - i + 1) / i);
  return value;
}

function leftTail(k, n, p, coefficient = logChoose(n, k)) {
  if (p === 1) return k === n ? 1 : 0;
  const logTerm = coefficient + k * Math.log(p) + (n - k) * Math.log1p(-p);
  let sum = 1;
  let term = 1;
  for (let i = k; i > 0; i--) {
    term *= (i / (n - i + 1)) * ((1 - p) / p);
    sum += term;
    if (term <= Number.EPSILON * sum) break;
  }
  return Math.exp(logTerm + Math.log(sum));
}

function upper(k, n, alpha) {
  if (k === n) return 1;
  if (k === 0) return -Math.expm1(Math.log(alpha) / n);
  const coefficient = logChoose(n, k);
  let lo = k / n, hi = 1;
  for (let i = 0; i < 56; i++) {
    const mid = (lo + hi) / 2;
    if (leftTail(k, n, mid, coefficient) > alpha) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** Each bound is individually one-sided 95%. Together they are not a two-sided 95% interval. */
export function binomialBounds(k, n) {
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(k) || n > MAX_ROWS || k < 0 || k > n) {
    throw new RangeError("Expected integer counts with 0 <= k <= n <= 100000.");
  }
  if (n === 0) return { lower: null, upper: null };
  return { lower: 1 - upper(n - k, n, ALPHA), upper: upper(k, n, ALPHA) };
}

function metric(count, total, side, target = null) {
  const bound = binomialBounds(count, total)[side];
  const rate = total ? count / total : null;
  let status = total ? "report-only" : "no-data";
  if (total && target !== null) {
    const ceiling = side === "upper";
    // This denominator could never pass a 95% test even at zero observed errors.
    const best = upper(0, total, ALPHA);
    if (ceiling ? best > target : 1 - best < target) status = "insufficient";
    else status = (ceiling ? bound <= target : bound >= target) ? "pass" : "miss";
  }
  return { count, total, rate, side, bound, target, status };
}

function validate(row, index) {
  const reject = (field) => { throw new Error("Invalid row " + (index + 1) + " (" + field + ")."); };
  if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).some((k) => !FIELDS.has(k))) reject("fields");
  if (typeof row.eventId !== "string" || !/^[a-zA-Z0-9_-]{1,96}$/u.test(row.eventId)) reject("eventId");
  if (!STRATA.includes(row.stratum) || !["claim", "headline"].includes(row.unit)) reject("stratum or unit");
  const headline = row.unit === "headline";
  const gold = headline ? HEADLINES.filter((x) => x !== "UNAVAILABLE") : CLAIM_VERDICTS;
  const predictions = headline ? HEADLINES : [...CLAIM_VERDICTS, "NOT_CHECKED", "UNAVAILABLE"];
  if (!gold.includes(row.gold) || !predictions.includes(row.candidate) || ("baseline" in row && !predictions.includes(row.baseline))) reject("verdict");
  for (const key of ["parity", "official", "primaryRecovered", "speakerCorrect"]) {
    if (key in row && typeof row[key] !== "boolean") reject(key);
  }
  if (headline && ("official" in row || "primaryRecovered" in row || "speakerCorrect" in row)) reject("claim metric on headline");
  if (!!row.official !== ("primaryRecovered" in row)) reject("primaryRecovered requires official and vice versa");
  for (const key of ["credits", "latencyMs"]) {
    if (key in row && (!Number.isSafeInteger(row[key]) || row[key] < 0 || row[key] > 1_000_000_000)) reject(key);
  }
}

// One primary row per event in each unit. Translations never increase the test denominator.
function splitEvents(rows) {
  const primary = new Map();
  const seen = new Set();
  for (const row of rows) {
    const key = row.eventId + ":" + row.stratum;
    if (seen.has(key)) throw new Error("Repeated event and stratum in one unit.");
    seen.add(key);
    if (row.parity) continue;
    if (primary.has(row.eventId)) throw new Error("Repeated event. Mark translations as parity rows.");
    primary.set(row.eventId, row);
  }
  const independent = Array.from(primary.values());
  const paired = independent.filter((r) => "baseline" in r).length;
  if (paired && paired !== independent.length) throw new Error("Incomplete baseline pairs in one unit.");
  const parity = {};
  for (const row of rows) {
    if (!row.parity) continue;
    const original = primary.get(row.eventId);
    if (!original || original.gold !== row.gold) throw new Error("Parity row needs a primary event with the same reference label.");
    const group = parity[row.stratum] ??= { matches: 0, disagreements: 0 };
    if (row.candidate === original.candidate) group.matches++;
    else group.disagreements++;
  }
  return { independent, parity };
}

function pairedComparison(rows, success) {
  const improved = rows.filter((r) => success(r.candidate, r.gold) && !success(r.baseline, r.gold)).length;
  const regressed = rows.filter((r) => !success(r.candidate, r.gold) && success(r.baseline, r.gold)).length;
  const discordant = improved + regressed;
  // A simultaneous upper bound on p(regressed) - p(improved), by Bonferroni.
  // The owner must pre-register a non-inferiority margin before interpreting superiority.
  const riskIncreaseUpper = rows.length
    ? upper(regressed, rows.length, ALPHA / 2) + upper(rows.length - improved, rows.length, ALPHA / 2) - 1
    : null;
  let exploratoryMcNemarP = null;
  if (discordant && !improved) exploratoryMcNemarP = 1;
  else if (discordant) {
    exploratoryMcNemarP = regressed <= discordant / 2
      ? leftTail(regressed, discordant, 0.5)
      : 1 - leftTail(improved - 1, discordant, 0.5);
  }
  return { total: rows.length, improved, regressed, riskIncreaseUpper, exploratoryMcNemarP };
}

function operational(rows) {
  const latencies = rows.filter((r) => "latencyMs" in r).map((r) => r.latencyMs).sort((a, b) => a - b);
  const costs = rows.filter((r) => "credits" in r);
  const totalCredits = costs.reduce((sum, r) => sum + r.credits, 0);
  const resolved = costs.filter((r) => decisive(r.candidate) && r.gold === r.candidate).length;
  return {
    timedRows: latencies.length,
    latencyP95Ms: latencies[Math.ceil(0.95 * latencies.length) - 1] ?? null,
    costedRows: costs.length, totalCredits,
    creditsPerCorrectResolution: resolved ? totalCredits / resolved : null,
  };
}

function decisive(verdict) {
  return ["SUPPORTED", "CONTRADICTED", "CONTAINS_FALSE", "CONTAINS_INACCURACY", "PARTIALLY_TRUE", "MISLEADING", "OUTDATED"].includes(verdict);
}

function summarize(rows, unit, group) {
  const negative = unit === "claim" ? "CONTRADICTED" : "CONTAINS_FALSE";
  const nonSupported = rows.filter((r) => r.gold !== "SUPPORTED");
  const nonNegative = rows.filter((r) => r.gold !== negative);
  const answerable = rows.filter((r) => decisive(r.gold));
  const combined = group === "overall" || group === "uz";
  const claimGate = unit === "claim" && group !== "uz-mixed";
  const overall = claimGate && group === "overall";
  const exact = (r) => r.candidate === r.gold;
  const lower = (pool, condition, target) => metric(pool.filter(condition).length, pool.length, "lower", target);
  const errors = (pool, verdict, target) => metric(pool.filter((r) => r.candidate === verdict).length, pool.length, "upper", target);
  const resolved = rows.filter((r) => decisive(r.candidate));
  return {
    count: rows.length,
    noDecisiveAnswers: rows.length > 0 && !resolved.length,
    falseSupported: errors(nonSupported, "SUPPORTED", claimGate ? (combined ? 0.02 : 0.05) : null),
    falseContradicted: errors(nonNegative, negative, claimGate ? (combined ? 0.03 : 0.05) : null),
    supportedPrecision: lower(rows.filter((r) => r.candidate === "SUPPORTED"), exact, overall ? 0.95 : null),
    contradictedPrecision: lower(rows.filter((r) => r.candidate === negative), exact, overall ? 0.90 : null),
    decisiveCoverage: lower(rows, (r) => decisive(r.candidate)),
    usefulResolution: lower(answerable, exact),
    outdatedRecall: lower(rows.filter((r) => r.gold === "OUTDATED"), exact),
    ...(unit === "claim" ? {
      primaryRecovery: lower(rows.filter((r) => r.official), (r) => r.primaryRecovered, overall ? 0.70 : null),
      speakerAccuracy: lower(rows.filter((r) => "speakerCorrect" in r), (r) => r.speakerCorrect),
    } : {}),
    operational: operational(rows),
    paired: rows.length && "baseline" in rows[0] ? {
      avoidFalseSupport: pairedComparison(nonSupported, (v) => v !== "SUPPORTED"),
      avoidFalseContradiction: pairedComparison(nonNegative, (v) => v !== negative),
      usefulResolution: pairedComparison(answerable, (v, g) => v === g),
    } : null,
  };
}

/** Scores only. Human approval, independence of event IDs and validity of the reviewed labels are external. */
export function evaluateVerification(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) throw new Error("Expected 1 to 100000 rows.");
  rows.forEach(validate);
  const report = { confidence: 0.95, scope: "one-sided per metric", releaseDecision: "human-review-required" };
  for (const unit of ["claim", "headline"]) {
    const { independent, parity } = splitEvents(rows.filter((r) => r.unit === unit));
    const groups = { parity };
    for (const key of ["overall", "uz", ...STRATA]) {
      const selected = independent.filter(({ stratum }) =>
        key === "overall" || key === stratum || (key === "uz" && stratum.startsWith("uz-")));
      if (selected.length || key === "overall") groups[key] = summarize(selected, unit, key);
    }
    report[unit] = groups;
  }
  return report;
}

function main() {
  const file = process.argv[2];
  if (process.argv.length !== 3 || !file.endsWith(".json")) {
    throw new Error("Usage: npm run evaluate:verify -- reviewed-outcomes.json");
  }
  let rows;
  try {
    const stats = statSync(file);
    if (!stats.isFile() || stats.size > 32 * 1024 * 1024) throw new Error();
    rows = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // Neither paths nor input values belong in a CI report.
    throw new Error("Expected a readable JSON file up to 32 MiB.");
  }
  process.stdout.write(JSON.stringify(evaluateVerification(rows), null, 2) + "\n");
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
