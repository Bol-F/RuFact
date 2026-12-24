import assert from "node:assert/strict";
import test from "node:test";
import { createHistoryService } from "#src/modules/account/application/history-service.ts";
import { createRedisHistoryStore } from "#src/modules/account/infrastructure/history-store.ts";
import { fitChatTurns, historyPayload, HISTORY_MAX_CHAT_CHARS, HISTORY_RETENTION_SECONDS } from "#src/modules/account/domain/history-payload.ts";

const secret = "test-only-session-secret-with-32-bytes!!";
function memoryStore() {
  const data = new Map();
  const taken = new Map();
  return {
    data,
    read: async key => Object.fromEntries(data.get(key) ?? []),
    enable: async key => { if (!data.has(key)) data.set(key, new Map()); data.get(key).set("on", "1"); return true; },
    save: async (key, field, value) => { if (!data.get(key)?.has("on")) return false; data.get(key).set(field, value); return true; },
    remove: async (key, ...fields) => { for (const field of fields) data.get(key)?.delete(field); },
    disable: async key => { data.delete(key); },
    isOn: async key => data.get(key)?.has("on") ?? false,
    forget: async key => { data.delete(key); taken.delete(key); },
    allow: async () => true,
    avatar: async (key, candidates) => {
      if (!taken.has(key)) { const free = candidates.find(code => ![...taken.values()].includes(code)); if (free) taken.set(key, free); }
      return taken.get(key) ?? null;
    },
  };
}
const id = "aaaaaaaa-1111";

test("nothing is stored until the user switches history on", async () => {
  const store = memoryStore();
  const service = createHistoryService({ store, secret, now: () => 1_000 });
  assert.equal(await service.save(7, "check", id, "private text"), "off");
  assert.equal(store.data.size, 0);
});

test("items are encrypted, private to their user, and removed with the switch", async () => {
  const store = memoryStore();
  const service = createHistoryService({ store, secret, now: () => 1_000 });
  await service.enable(7);
  assert.equal(await service.save(7, "check", id, "  private text "), "saved");
  const stored = JSON.stringify([...store.data].map(([key, fields]) => [key, [...fields]]));
  assert.ok(!stored.includes("private text"));
  assert.ok(!stored.includes("history-user"));
  assert.deepEqual((await service.list(7)).checks.map(item => item.text), ["private text"]);
  assert.deepEqual((await service.list(8)).checks, []);
  await service.disable(7);
  assert.deepEqual(await service.list(7), { enabled: false, checks: [], chats: [] });
});

test("a value moved to another user or field does not decrypt", async () => {
  const store = memoryStore();
  const service = createHistoryService({ store, secret, now: () => 1_000 });
  await service.enable(7);
  await service.enable(8);
  await service.save(7, "check", id, "private text");
  const [first, second] = [...store.data.values()];
  second.set(`check:${id}`, first.get(`check:${id}`));
  assert.deepEqual((await service.list(8)).checks, []);
});

test("expired items are not returned, and looking at the history removes them for good", async () => {
  let time = 1_000;
  const store = memoryStore();
  const service = createHistoryService({ store, secret, now: () => time });
  await service.enable(7);
  await service.save(7, "check", id, "old");
  time += HISTORY_RETENTION_SECONDS * 1000 + 1;
  await service.save(7, "check", "bbbbbbbb-2222", "new");
  assert.deepEqual((await service.list(7)).checks.map(item => item.text), ["new"]);
  assert.deepEqual([...store.data.values()].flatMap(fields => [...fields.keys()]), ["on", "check:bbbbbbbb-2222"]);
});

test("invalid items are refused and long chats are trimmed from the oldest turn", async () => {
  assert.equal(historyPayload("check", "x".repeat(5_001)), null);
  assert.equal(historyPayload("chat", [{ question: "q" }]), null);
  const turns = Array.from({ length: 30 }, (_, index) => ({
    question: `q${index}`, reply: { status: "complete", text: "a".repeat(1_900), sources: [{ id: "s", title: "t", url: "javascript:alert(1)" }] },
  }));
  const kept = fitChatTurns(turns);
  assert.ok(kept.length > 0 && kept.length < 30);
  assert.equal(kept.at(-1).question, "q29");
  const short = Array.from({ length: 31 }, (_, index) => ({ question: `s${index}`, reply: { status: "complete", text: "ok", sources: [] } }));
  assert.equal(fitChatTurns(short).length, 30);
  // A reopened conversation still has the button its text speaks about.
  const helper = [{ question: "2+2=5", reply: { status: "complete", text: "Press the button below.", sources: [], pages: ["check"], toCheck: true } }];
  assert.deepEqual(fitChatTurns(helper), helper);
  assert.deepEqual(JSON.parse(historyPayload("chat", helper)).turns, helper);
  assert.ok(historyPayload("chat", fitChatTurns(short)));
  assert.deepEqual(kept.at(-1).reply.sources, []);
  assert.ok(historyPayload("chat", kept).length <= HISTORY_MAX_CHAT_CHARS);
  const service = createHistoryService({ store: memoryStore(), secret, now: () => 1_000 });
  await service.enable(7);
  assert.equal(await service.save(7, "check", "short", "text"), "invalid");
});

test("each account keeps one avatar that no other account has", async () => {
  const store = memoryStore();
  const service = createHistoryService({ store, secret, now: () => 1_000 });
  const first = await service.avatar(7);
  assert.match(first, /^[a-z0-9-]+(\.[a-z0-9-]+){5}$/u);
  assert.equal(await service.avatar(7), first);
  await service.disable(7);
  assert.equal(await service.avatar(7), first);
  const others = await Promise.all(Array.from({ length: 100 }, (_, index) => service.avatar(100 + index)));
  assert.equal(new Set([first, ...others]).size, 101);
});


test("deleting the account removes the history, the switch and the picture, and frees the picture for others", async t => {
  const calls = [];
  let code = "1.2.3.4.5.6", saved = 1;
  const chain = { exec: async () => { calls.push(["exec"]); return []; } };
  for (const command of ["del", "zrem", "hdel", "srem"]) chain[command] = (...args) => { calls.push([command, ...args]); return chain; };
  const store = createRedisHistoryStore({
    hget: async () => code, hexists: async (...args) => { calls.push(["hexists", ...args]); return 1; }, multi: () => chain, eval: async () => saved,
  }, "site:history:");
  const service = createHistoryService({ store, secret, now: () => 1_000 });
  assert.equal(await service.isOn(7), true);
  const key = calls[0][1].slice("site:history:".length);
  await service.forget(7);
  assert.deepEqual(calls, [["hexists", `site:history:${key}`, "on"], ["del", `site:history:${key}`], ["zrem", "site:history:users", key],
    ["hdel", "site:history:avatars", key], ["srem", "site:history:avatars-used", code], ["exec"]]);
  calls.length = 0; code = null;
  await service.forget(7);
  assert.deepEqual(calls.map(([name]) => name), ["del", "zrem", "hdel", "exec"], "somebody without a picture");

  const logged = t.mock.method(console, "error", () => undefined);
  assert.equal(await service.save(7, "check", id, "text"), "saved");
  saved = 2;
  assert.equal(await service.save(7, "check", id, "text"), "saved");
  assert.equal(logged.mock.callCount(), 1, "a database without ends for single items is reported, without personal data");
  assert.deepEqual(logged.mock.calls[0].arguments, ["The database gave a history item no end of its own."]);
  saved = 0;
  assert.equal(await service.save(7, "check", id, "text"), "off");
});
