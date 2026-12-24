import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { binomialBounds, evaluateVerification } from "../../../scripts/evaluate-verification.mjs";

// Counts only. These fabricated outcomes exercise arithmetic and must never enter a product benchmark.
function events(n, defaults = {}) {
  return Array.from({ length: n }, (_, i) => ({
    eventId: "event-" + i, stratum: "uz-latn", unit: "claim", gold: "CONTRADICTED", candidate: "CONTRADICTED", ...defaults,
  }));
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-10, String(actual) + " differs from " + expected);
}

test("one-sided exact bounds include edge cases and large central counts", () => {
  const { lower, upper } = binomialBounds(7, 200);
  close(lower, 0.016539635017895);
  close(upper, 0.064732522136849);
  close(binomialBounds(0, 100).upper, 1 - 0.05 ** 0.01);
  close(binomialBounds(50, 50).lower, 0.05 ** 0.02);
  close(binomialBounds(1, 100000).lower, 1 - 0.95 ** (1 / 100000));
  const center = binomialBounds(50000, 100000);
  close(center.lower + center.upper, 1);
  assert.ok(center.lower > 0.49 && center.lower < 0.5);
  assert.deepEqual(binomialBounds(0, 0), { lower: null, upper: null });
  for (const counts of [[-1, 3], [4, 3], [0.3, 3], [0, NaN], [2, Infinity], [1, 100001]]) {
    assert.throws(() => binomialBounds(...counts), RangeError);
  }
});

test("error ceilings use the upper bound, quality floors use the lower bound", () => {
  const rows = events(200);
  for (const row of rows.slice(0, 7)) row.candidate = "SUPPORTED";
  const scores = evaluateVerification(rows).claim.overall;
  assert.equal(scores.falseSupported.status, "miss");
  assert.equal(scores.falseSupported.side, "upper");
  close(scores.falseSupported.bound, 0.064732522136849);
  assert.equal(scores.contradictedPrecision.side, "lower");
  assert.equal(scores.contradictedPrecision.status, "pass");
  for (const [n, status] of [[100, "insufficient"], [148, "insufficient"], [149, "pass"]]) {
    assert.equal(evaluateVerification(events(n)).claim.uz.falseSupported.status, status);
  }
  for (const [n, status] of [[98, "insufficient"], [99, "pass"]]) {
    assert.equal(evaluateVerification(events(n, { gold: "SUPPORTED", candidate: "SUPPORTED" })).claim.overall.falseContradicted.status, status);
  }
});

test("all nonmatching gold classes enter each error denominator, output precision is separate", () => {
  const rows = events(7);
  const labels = ["SUPPORTED", "CONTRADICTED", "OUTDATED", "CONFLICTING", "MISLEADING", "PARTIALLY_TRUE", "UNVERIFIED"];
  rows.forEach((r, i) => {
    r.gold = labels[i];
    r.candidate = i % 2 ? "CONTRADICTED" : "SUPPORTED";
  });
  const metrics = evaluateVerification(rows).claim.overall;
  assert.equal(metrics.falseSupported.rate, 3 / 6);
  assert.equal(metrics.falseContradicted.rate, 2 / 6);
  assert.equal(metrics.supportedPrecision.rate, 1 / 4);
  assert.equal(metrics.contradictedPrecision.rate, 1 / 3);
  assert.equal(metrics.outdatedRecall.rate, 0);
  assert.equal(metrics.usefulResolution.rate, 2 / 5);
});

test("all-abstain system has no precision data, zero usefulness and no release decision", () => {
  const rows = events(300, { candidate: "UNVERIFIED" });
  rows[0].candidate = "UNAVAILABLE";
  rows[1].candidate = "NOT_CHECKED";
  const report = evaluateVerification(rows);
  const metrics = report.claim.overall;
  assert.equal(metrics.falseSupported.status, "pass");
  assert.equal(metrics.noDecisiveAnswers, true);
  assert.equal(metrics.decisiveCoverage.rate, 0);
  assert.equal(metrics.usefulResolution.bound, 0);
  assert.equal(metrics.supportedPrecision.status, "no-data");
  assert.equal(metrics.contradictedPrecision.rate, null);
  assert.equal(report.releaseDecision, "human-review-required");
});

test("translations are parity-only, primary event duplication is rejected, headlines stay separate", () => {
  const [claim] = events(1);
  const translation = { ...claim, stratum: "uz-cyrl", candidate: "UNVERIFIED" };
  assert.throws(() => evaluateVerification([claim, translation]), /Repeated event/u);
  assert.throws(() => evaluateVerification([claim, claim]), /Repeated event/u);
  translation.parity = true;
  assert.throws(() => evaluateVerification([translation]), /Parity/u);
  assert.throws(() => evaluateVerification([claim, { ...translation, gold: "OUTDATED" }]), /Parity/u);
  const headline = { ...claim, unit: "headline", gold: "PARTLY_VERIFIED", candidate: "CONTAINS_FALSE" };
  const report = evaluateVerification([translation, headline, claim]);
  assert.equal(report.claim.overall.count, 1);
  assert.equal(report.claim.uz.count, 1);
  assert.equal(report.claim.parity["uz-cyrl"].disagreements, 1);
  assert.equal(report.headline.overall.falseContradicted.rate, 1);
  assert.equal(report.headline.overall.falseContradicted.status, "report-only");
});

test("language groups and optional measurements keep their own denominators", () => {
  const rows = events(5);
  rows.forEach((row, i) => { row.stratum = ["uz-latn", "uz-cyrl", "uz-mixed", "en", "ru"][i]; });
  Object.assign(rows[0], { official: true, primaryRecovered: false, speakerCorrect: true, latencyMs: 40, credits: 3 });
  Object.assign(rows[1], { official: true, primaryRecovered: true, latencyMs: 80, credits: 1, candidate: "UNAVAILABLE" });
  const { claim } = evaluateVerification(rows);
  assert.equal(claim.overall.count, 5);
  assert.equal(claim.uz.count, 3);
  assert.equal(claim.en.count, 1);
  assert.equal(claim["uz-mixed"].falseSupported.status, "report-only");
  assert.equal(claim.uz.primaryRecovery.rate, 0.5);
  assert.equal(claim.uz.speakerAccuracy.total, 1);
  assert.equal(claim.uz.operational.creditsPerCorrectResolution, 4);
  assert.equal(claim.uz.operational.latencyP95Ms, 80);
});

test("comparisons with a baseline are paired, directional and never count unpaired samples", () => {
  const rows = events(6, { baseline: "SUPPORTED" });
  const scores = evaluateVerification(rows).claim.overall.paired.avoidFalseSupport;
  assert.equal(scores.improved, 6);
  close(scores.exploratoryMcNemarP, 1 / 64);
  rows[0].candidate = "SUPPORTED";
  rows[0].baseline = "CONTRADICTED";
  close(evaluateVerification(rows).claim.overall.paired.avoidFalseSupport.exploratoryMcNemarP, 7 / 64);
  const reversed = rows.map((r) => ({ ...r, baseline: r.candidate, candidate: r.baseline }));
  close(evaluateVerification(reversed).claim.overall.paired.avoidFalseSupport.exploratoryMcNemarP, 63 / 64);
  delete rows[2].baseline;
  assert.throws(() => evaluateVerification(rows), /Incomplete/u);
});

test("invalid or identifiable fields, unnormalized ML labels and incomplete source data fail closed", () => {
  for (const row of [
    { text: "not accepted" }, { baseline: "REAL" }, { gold: "UNAVAILABLE" }, { eventId: "a/b" }, { stratum: "unknown" },
    { primaryRecovered: true }, { official: true }, { credits: -1 }, { speakerCorrect: "yes" },
  ]) assert.throws(() => evaluateVerification(events(1, row)), /Invalid row 1/u);
  assert.throws(() => evaluateVerification([]));
});
