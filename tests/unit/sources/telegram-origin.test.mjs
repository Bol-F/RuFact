import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { channelIdCandidate, linkedHandles, lookUpChannels, pinCandidate, reviewQueue } from "../../../scripts/registry-review.mjs";
import { assessTelegramSource, resolveTelegramOrigin } from "#src/modules/sources/domain/telegram-origin.ts";
import { compiled, reviewedDraft, today, healthClaim } from "../../helpers/reviewed-registry.mjs";

const mockPeer = -100000000001;
const origin = {
  type: "channel", message_id: 11, date: Date.parse("2026-12-15T19:01:00Z") / 1000,
  chat: { type: "channel", id: mockPeer, username: "SSVUZ" },
};

function pin(source = reviewedDraft()) {
  const channel = source.raw.channels.find(c => c.type === "telegram");
  channel.telegram_peer_id = mockPeer;
  channel.peer_id_verified_at = "2026-12-15";
  return source;
}

test("review queue and CLI only propose pins for the registered public handle without retaining post data", () => {
  const source = reviewedDraft();
  source.raw.review = { status: "unreviewed", reviewers: [] };
  const drafts = compiled(source);
  assert.deepEqual(reviewQueue(today, drafts), [{ id: "uz.ssv", reviewRequired: true, missingPins: ["@ssvuz"] }]);
  assert.deepEqual(pinCandidate("uz.ssv", { ...origin, author_signature: "private", text: "private" }, today, drafts), {
    registryId: "uz.ssv", handle: "@ssvuz", requiresReview: true,
    proposal: { telegram_peer_id: mockPeer, peer_id_verified_at: today },
  });
  assert.equal(pinCandidate("uz.ssv", { ...origin, chat: { ...origin.chat, username: "ssvuz2" } }, today, drafts), null);
  assert.equal(pinCandidate("uz.ssv", origin, today, compiled(pin(reviewedDraft("uz.iiv")), reviewedDraft())), null);
  assert.equal(resolveTelegramOrigin(origin, today, drafts), null);
  assert.deepEqual(reviewQueue(today, compiled(pin())), []);
});

test("pins require dated independent ownership evidence and one unique channel ID", () => {
  const source = pin();
  const channel = source.raw.channels.find(c => c.type === "telegram");
  assert.throws(() => compiled(source, pin(reviewedDraft("uz.iiv"))), /duplicate Telegram/u);
  for (const peer of [0, 25, -1.5, -(2 ** 52), String(mockPeer)]) {
    channel.telegram_peer_id = peer;
    assert.throws(() => compiled(source), /negative integer/u);
  }
  channel.telegram_peer_id = mockPeer;
  channel.peer_id_verified_at = null;
  assert.throws(() => compiled(source), /peer_id_verified_at/u);
  channel.peer_id_verified_at = "2026-12-16";
  assert.throws(() => compiled(source), /subsequent review/u);
  channel.peer_id_verified_at = "2026-12-15";
  channel.verification = "self-only";
  assert.throws(() => compiled(source), /linked-from-official/u);
});

test("identity requires an unambiguous reviewed channel and numeric ID, never a username alone", () => {
  const source = pin();
  const entries = compiled(source);
  assert.deepEqual(resolveTelegramOrigin(origin, today, entries), {
    registryId: "uz.ssv", date: today, messageId: 11, peerId: mockPeer,
  });
  for (const variant of [
    null, {}, { ...origin, type: "user" }, { ...origin, date: Number.MAX_SAFE_INTEGER },
    { ...origin, message_id: -1 }, { ...origin, chat: { ...origin.chat, type: "supergroup" } },
    { ...origin, chat: { ...origin.chat, id: mockPeer - 1 } }, { ...origin, chat: { ...origin.chat, id: String(mockPeer) } },
    { ...origin, chat: { ...origin.chat, username: "new_org" } },
  ]) assert.equal(resolveTelegramOrigin(variant, today, entries), null);
  assert.equal(resolveTelegramOrigin(origin, "2027-01-01", entries), null);
  assert.equal(resolveTelegramOrigin(origin, "2026-12-15", entries), null);
  assert.equal(resolveTelegramOrigin(origin, today, [...entries, ...entries]), null);
  assert.equal(resolveTelegramOrigin(origin, today, compiled(reviewedDraft())), null);
  source.raw.valid_from = "2026-12-17";
  assert.equal(resolveTelegramOrigin(origin, today, compiled(source)), null);
  source.raw.valid_from = null;
  source.raw.review.status = "unreviewed";
  assert.equal(resolveTelegramOrigin(origin, today, compiled(source)), null);
});

test("a verified post authenticates only its own statements, with the right date and scope", () => {
  const entries = compiled(pin());
  for (const claimType of ["official_statement", "quote"]) {
    const result = assessTelegramSource(origin, { ...healthClaim, claimType }, entries);
    assert.equal(result.standing, "primary");
    assert.equal(result.scope, "statement-made");
  }
  for (const change of [
    { claimType: "official_decision" }, { claimType: "event" }, { claimType: "official_statistic" },
    { attributedTo: null }, { attributedTo: "uz.iiv" }, { jurisdiction: "KZ" }, { topic: "banking" },
    { claimDate: "2026-12-15" },
  ]) assert.equal(assessTelegramSource(origin, { ...healthClaim, ...change }, entries).standing, "context");
});

const TOKEN = ["123456789", "offline_fixture_token_for_tests_only_x"].join(":");
const channelInfo = (more = {}) => ({ ok: true, result: { id: mockPeer, type: "channel", username: "ssvuz", title: "Private title", ...more } });

test("a channel ID is asked only for a handle the official site links, and stays a proposal", async () => {
  const drafts = compiled(reviewedDraft());
  assert.deepEqual(linkedHandles("uz.ssv", drafts), ["@ssvuz"]);
  assert.deepEqual(linkedHandles("uz.unknown", drafts), []);
  const asked = [];
  const found = await lookUpChannels("uz.ssv", { token: TOKEN, today, entries: drafts, fetchImpl: async (url, init) => { asked.push([url, JSON.parse(init.body)]); return Response.json(channelInfo()); } });
  assert.deepEqual(asked, [[`https://api.telegram.org/bot${TOKEN}/getChat`, { chat_id: "@ssvuz" }]]);
  assert.deepEqual(found, [{ registryId: "uz.ssv", handle: "@ssvuz", requiresReview: true, proposal: { telegram_peer_id: mockPeer, peer_id_verified_at: today } }]);
  // The entry itself is untouched: a forward from that channel is still not official.
  assert.equal(resolveTelegramOrigin(origin, today, drafts), null);
  await assert.rejects(lookUpChannels("uz.unknown", { token: TOKEN, today, entries: drafts, fetchImpl: async () => assert.fail("nothing to ask") }), /No Telegram channel/u);
  await assert.rejects(lookUpChannels("uz.ssv", { token: "", today, entries: drafts, fetchImpl: async () => assert.fail("no token") }), /TELEGRAM_BOT_TOKEN/u);
});

test("a look-alike channel, a group, a user and another organization's channel give no ID", () => {
  const drafts = compiled(reviewedDraft());
  for (const more of [{ username: "ssvuz_official" }, { username: "ssv_uz" }, { username: undefined }, { type: "supergroup" }, { type: "private", id: 42 }, { id: 42 }, { id: String(mockPeer) }]) {
    assert.equal(channelIdCandidate("uz.ssv", "@ssvuz", channelInfo(more), today, drafts), null, JSON.stringify(more));
  }
  for (const body of [null, {}, { ok: false, result: channelInfo().result }, "x"]) assert.equal(channelIdCandidate("uz.ssv", "@ssvuz", body, today, drafts), null);
  assert.equal(channelIdCandidate("uz.ssv", "@ssvuz", channelInfo(), today, compiled(pin(reviewedDraft("uz.iiv")), reviewedDraft())), null);
  // A second, different ID for a channel that already has one needs people, not a tool.
  assert.equal(channelIdCandidate("uz.ssv", "@ssvuz", channelInfo({ id: mockPeer - 1 }), today, compiled(pin())), null);
});

test("a failed lookup says only that there is no proposal, never the token or the address", async () => {
  const drafts = compiled(reviewedDraft());
  for (const fetchImpl of [
    async (url) => { throw new Error(`request to ${url} failed`); },
    async () => new Response("<html>", { status: 502 }),
    async () => Response.json({ ok: false, error_code: 401, description: "Unauthorized" }, { status: 401 }),
  ]) {
    const result = await lookUpChannels("uz.ssv", { token: TOKEN, today, entries: drafts, fetchImpl });
    assert.deepEqual(result, [{ registryId: "uz.ssv", handle: "@ssvuz", requiresReview: true, proposal: null }]);
    assert.doesNotMatch(JSON.stringify(result), /123456789|api\.telegram/u);
  }
});
