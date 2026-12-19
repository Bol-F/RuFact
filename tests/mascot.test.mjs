import assert from "node:assert/strict";
import test from "node:test";
import { MASCOT_DEFAULTS, parseMascot } from "../lib/mascot.ts";

test("mascot settings are off by default and ignore unknown or broken values", () => {
  assert.deepEqual(parseMascot(null), MASCOT_DEFAULTS);
  assert.equal(MASCOT_DEFAULTS.on, false);
  assert.deepEqual(parseMascot("not json"), MASCOT_DEFAULTS);
  assert.deepEqual(parseMascot('{"on":"yes","size":"huge","side":"top","walk":"no"}'), MASCOT_DEFAULTS);
  assert.deepEqual(parseMascot('{"on":true,"size":"large","side":"left","walk":false}'), { on: true, size: "large", side: "left", walk: false });
});
