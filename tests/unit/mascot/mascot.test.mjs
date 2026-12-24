import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { MASCOT_DEFAULTS, parseMascot } from "#src/modules/mascot/client/mascot.ts";

test("mascot settings are off by default and ignore unknown or broken values", () => {
  assert.deepEqual(parseMascot(null), MASCOT_DEFAULTS);
  assert.equal(MASCOT_DEFAULTS.on, false);
  assert.deepEqual(parseMascot("not json"), MASCOT_DEFAULTS);
  assert.deepEqual(parseMascot('{"on":"yes","size":"huge","side":"top","walk":"no"}'), MASCOT_DEFAULTS);
  assert.deepEqual(parseMascot('{"on":true,"size":"large","side":"left","walk":false}'), { on: true, size: "large", side: "left", walk: false });
});

test("an avatar only ever holds known parts and survives a round trip", async () => {
  const { AVATAR_COMBINATIONS, avatarCode, parseAvatar, randomAvatar } = await import("#src/modules/account/domain/avatar.ts");
  for (const bad of [null, "", "1", "navy.8.sharp.ring.star", "url(x).8.sharp.ring.star.gold"]) assert.equal(parseAvatar(bad), null);
  const last = randomAvatar(choices => choices - 1);
  assert.deepEqual(parseAvatar(avatarCode(last)), last);
  assert.equal(AVATAR_COMBINATIONS, 4096);
});
