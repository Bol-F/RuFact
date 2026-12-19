import assert from "node:assert/strict";
import test from "node:test";
import { loadClaims, score, stratumOf, wilson, parseJsonl } from "../scripts/evaluate-claims.mjs";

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
