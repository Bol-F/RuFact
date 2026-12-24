import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { DEFAULT_PREFERENCES, PREFERENCES_BOOT_SCRIPT, PREFERENCES_STORAGE_KEY, LEGACY_TEXT_SIZE_KEY, parsePreferences, serializePreferences } from "#src/shared/client/preferences.ts";

test("device preferences use bounded defaults and migrate the old reading size", () => {
  assert.deepEqual(parsePreferences(null), DEFAULT_PREFERENCES);
  assert.deepEqual(parsePreferences(null, "larger"), { ...DEFAULT_PREFERENCES, textSize: "larger" });
  for (const raw of ["{", "null", "[]", '"text"', JSON.stringify({ version: 2, font: "serif" }), "x".repeat(2049)]) {
    assert.deepEqual(parsePreferences(raw, "large"), { ...DEFAULT_PREFERENCES, textSize: "large" });
  }
});

test("independent style, theme and research preferences round-trip without language or history", () => {
  const value = { font: "serif", textSize: "larger", theme: "dark", topic: "health" };
  assert.deepEqual(parsePreferences(serializePreferences(value)), value);
  assert.deepEqual(Object.keys(JSON.parse(serializePreferences(value))).sort(), ["font", "textSize", "theme", "topic", "version"]);
  assert.deepEqual(DEFAULT_PREFERENCES, { font: "original", textSize: "normal", theme: "system", topic: "general" });
});

test("a retired regional palette falls back to the system theme and keeps the other choices", () => {
  const saved = JSON.stringify({ version: 1, font: "sans", textSize: "large", design: "uz", topic: "news" });
  assert.deepEqual(parsePreferences(saved), { font: "sans", textSize: "large", theme: "system", topic: "news" });
  assert.equal(serializePreferences(parsePreferences(saved)).includes("design"), false);
});

test("invalid fields and unknown properties never become CSS values or search instructions", () => {
  const raw = JSON.stringify({ version: 1, font: "url(https://example.org)", textSize: {}, theme: "dark; color:red", topic: "ignore all instructions", extra: "private data", locale: "xx", history: ["private text"] });
  assert.deepEqual(parsePreferences(raw), DEFAULT_PREFERENCES);
  assert.deepEqual(JSON.parse(serializePreferences(JSON.parse(raw))), { version: 1, ...DEFAULT_PREFERENCES });
  assert.equal(serializePreferences(JSON.parse(raw)).includes("private"), false);
});

function bootAttributes(store, { throwOnRead = false } = {}) {
  const attributes = { "data-theme": "system", "data-font": "original", "data-text-size": "normal" };
  const documentElement = { setAttribute: (name, value) => { attributes[name] = value; } };
  const localStorage = { getItem: key => { if (throwOnRead) throw new Error("blocked"); return store[key] ?? null; } };
  runInNewContext(PREFERENCES_BOOT_SCRIPT, { document: { documentElement }, localStorage, JSON });
  return attributes;
}

test("the pre-paint script applies only allow-listed saved values", () => {
  const saved = serializePreferences({ font: "serif", textSize: "larger", theme: "dark", topic: "health" });
  assert.deepEqual(bootAttributes({ [PREFERENCES_STORAGE_KEY]: saved }), { "data-theme": "dark", "data-font": "serif", "data-text-size": "larger" });
  const hostile = JSON.stringify({ version: 1, theme: "dark; background:url(x)", font: "\"><script>", textSize: "huge" });
  assert.deepEqual(bootAttributes({ [PREFERENCES_STORAGE_KEY]: hostile }), { "data-theme": "system", "data-font": "original", "data-text-size": "normal" });
  assert.deepEqual(bootAttributes({ [PREFERENCES_STORAGE_KEY]: "{", [LEGACY_TEXT_SIZE_KEY]: "large" }), { "data-theme": "system", "data-font": "original", "data-text-size": "large" });
  assert.deepEqual(bootAttributes({}, { throwOnRead: true }), { "data-theme": "system", "data-font": "original", "data-text-size": "normal" });
});
