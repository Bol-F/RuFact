import "./helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canRetryAssessment,
  canStartFlagRound,
  deadlinesFor,
  effectiveVerifyProfile,
  extractionTimeoutMs,
  PLATFORM_MARGIN_MS,
  providerTimeoutMs,
  timingFor,
} from "../../lib/verify/timing.ts";

test("timingFor(60): the short profile", () => {
  const short = timingFor(60);
  assert.equal(short.name, "short");
  assert.equal(short.softDeadlineMs, 45_000);
  assert.equal(short.minStartMs, 8_000);
  assert.deepEqual(short.allowedProfiles, ["lite"]);
  assert.deepEqual(short.rounds, ["R1"]);
  assert.equal(short.structuralRetryMinRemainingMs, null);
  assert.equal(short.flagRoundsMinRemainingMs, null);
  assert.deepEqual(short.timeoutsMs, { extraction: 10_000, r1: 8_000, r2: null, extract: 10_000, assess: 12_000, retry: null });
  assert.equal(short.tavilyExtractTimeoutSeconds, 8);
  assert.ok(Object.isFrozen(short) && Object.isFrozen(short.timeoutsMs));
});

test("timingFor(120): the standard profile with R2 and the structural retry", () => {
  const standard = timingFor(120);
  assert.equal(standard.name, "standard");
  assert.equal(standard.softDeadlineMs, 100_000);
  assert.equal(standard.minStartMs, 20_000);
  assert.deepEqual(standard.allowedProfiles, ["lite", "full"]);
  assert.deepEqual(standard.rounds, ["R1", "R2"]);
  assert.equal(standard.structuralRetryMinRemainingMs, 25_000);
  assert.equal(standard.flagRoundsMinRemainingMs, 35_000);
  assert.deepEqual(standard.timeoutsMs, { extraction: 12_000, r1: 8_000, r2: 8_000, extract: 12_000, assess: 15_000, retry: 12_000 });
  assert.equal(standard.tavilyExtractTimeoutSeconds, 10);
});

test("any other maxDuration is a programming error", () => {
  for (const value of [0, 30, 59, 61, 90, 119, 121, 300, 60.5, -60, Number.NaN, Infinity, "60", null, undefined]) {
    assert.throws(() => timingFor(value), RangeError, String(value));
  }
});

test("invariant: soft deadline + 2.5 + 2.5 + 0.5 s <= maxDuration - 9 s", () => {
  for (const maxDuration of [60, 120]) {
    const profile = timingFor(maxDuration);
    const { write, refund, cpu } = profile.reservesMs;
    assert.deepEqual([write, refund, cpu], [2_500, 2_500, 500]);
    assert.equal(profile.hardBoundaryMs, profile.softDeadlineMs + write + refund + cpu);
    assert.ok(profile.hardBoundaryMs <= maxDuration * 1_000 - PLATFORM_MARGIN_MS, `${maxDuration}: ${profile.hardBoundaryMs}`);
    assert.equal(PLATFORM_MARGIN_MS, 9_000);
    assert.ok(profile.clientAbortMs > maxDuration * 1_000);
    assert.equal(profile.clientAbortMs, maxDuration * 1_000 + 5000);
    // Every single provider timeout fits in the soft deadline.
    for (const value of Object.values(profile.timeoutsMs)) if (value !== null) assert.ok(value < profile.softDeadlineMs);
  }
});

test("deadlines count from t0", () => {
  const t0 = 1_765_609_200_000;
  assert.deepEqual(deadlinesFor(timingFor(60), t0), { t0, softDeadlineAt: t0 + 45_000, hardBoundaryAt: t0 + 50_500, deadlineAt: t0 + 60_000 });
  assert.deepEqual(deadlinesFor(timingFor(120), t0), { t0, softDeadlineAt: t0 + 100_000, hardBoundaryAt: t0 + 105_500, deadlineAt: t0 + 120_000 });
});

test("no new provider call starts with less than minStartMs left; timeouts never pass the soft deadline", () => {
  const short = timingFor(60);
  const { softDeadlineAt } = deadlinesFor(short, 0);
  assert.equal(providerTimeoutMs(short, 8_000, 0, softDeadlineAt), 8_000);
  assert.equal(providerTimeoutMs(short, 12_000, 30_000, softDeadlineAt), 12_000);
  assert.equal(providerTimeoutMs(short, 12_000, 35_000, softDeadlineAt), 10_000);
  assert.equal(providerTimeoutMs(short, 8_000, 37_000, softDeadlineAt), 8_000);
  assert.equal(providerTimeoutMs(short, 8_000, 37_001, softDeadlineAt), null);
  assert.equal(providerTimeoutMs(short, 8_000, 50_000, softDeadlineAt), null);
  const standard = timingFor(120);
  const late = deadlinesFor(standard, 0).softDeadlineAt;
  assert.equal(providerTimeoutMs(standard, 15_000, 80_000, late), 15_000);
  assert.equal(providerTimeoutMs(standard, 15_000, 80_001, late), null);
});

test("extraction timeout: min(cap, soft deadline - now - reserve), CPU fallback below 4 s", () => {
  const short = timingFor(60);
  const shortSoft = deadlinesFor(short, 0).softDeadlineAt;
  assert.equal(extractionTimeoutMs(short, 0, shortSoft), 10_000);
  assert.equal(extractionTimeoutMs(short, 18_000, shortSoft), 7_000);
  assert.equal(extractionTimeoutMs(short, 21_000, shortSoft), 4_000);
  assert.equal(extractionTimeoutMs(short, 21_001, shortSoft), null);
  const standard = timingFor(120);
  const standardSoft = deadlinesFor(standard, 0).softDeadlineAt;
  assert.equal(extractionTimeoutMs(standard, 0, standardSoft), 12_000);
  assert.equal(extractionTimeoutMs(standard, 36_000, standardSoft), 4_000);
  assert.equal(extractionTimeoutMs(standard, 36_001, standardSoft), null);
});

test("short has only lite, only R1, no flag rounds and no structural retry", () => {
  const short = timingFor(60);
  const standard = timingFor(120);
  assert.deepEqual(effectiveVerifyProfile(short, "full"), { profile: "lite", downgraded: true });
  assert.deepEqual(effectiveVerifyProfile(short, "lite"), { profile: "lite", downgraded: false });
  assert.deepEqual(effectiveVerifyProfile(standard, "full"), { profile: "full", downgraded: false });
  assert.equal(canStartFlagRound(short, 0, 45_000), false);
  assert.equal(canRetryAssessment(short, 0, 45_000), false);
  assert.equal(canStartFlagRound(standard, 65_000, 100_000), true);
  assert.equal(canStartFlagRound(standard, 65_001, 100_000), false);
  assert.equal(canRetryAssessment(standard, 75_000, 100_000), true);
  assert.equal(canRetryAssessment(standard, 75_001, 100_000), false);
});
