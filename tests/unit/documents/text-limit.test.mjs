import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { limitText } from "#src/modules/documents/domain/text-limit.ts";

test("short text is returned unchanged", () => {
  assert.deepEqual(limitText("abc", 10), { text: "abc", truncated: false });
});

test("a cut never splits an emoji surrogate pair", () => {
  const value = "a".repeat(9) + "😀" + "b".repeat(20);
  const { text, truncated } = limitText(value, 10, 100);
  assert.equal(truncated, true);
  assert.equal(text, "a".repeat(9));
  assert.doesNotMatch(text, /[\ud800-\udbff]$/u);
});

test("a cut prefers a word boundary near the limit", () => {
  const value = `${"a".repeat(6)} ${"b".repeat(20)}`;
  assert.equal(limitText(value, 10, 3).text, "aaaaaa");
});
