import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { Redis } from "@upstash/redis";
import { createHistoryService } from "#src/modules/account/application/history-service.ts";
import { createRedisHistoryStore, MAX_HISTORY_USERS } from "#src/modules/account/infrastructure/history-store.ts";
import { fitChatTurns, historyPayload, HISTORY_MAX_CHAT_CHARS, HISTORY_RETENTION_SECONDS } from "#src/modules/account/domain/history-payload.ts";
import { createActivityService } from "#src/modules/activity/application/activity-service.ts";
import { createRedisActivityStore } from "#src/modules/activity/infrastructure/activity-store.ts";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";

const secret = "test-only-session-secret-with-32-bytes!!";
const START = 1_800_000_000_000, DAY = 86_400_000;
const id = "aaaaaaaa-1111";
const turn = (question, answer = "ok") => ({ question, reply: { status: "complete", text: answer, sources: [] } });
const EMPTY = { checks: [], chats: [] };

/** The real client and the real storage over a made-up database: the agreement in the records decides what may be saved. */
function start(t) {
  const clock = { now: START };
  const database = createFakeUpstash({ now: () => clock.now });
  t.mock.method(globalThis, "fetch", database.fetch);
  const redis = new Redis({ url: "https://redis.example.invalid", token: "fake", retry: false }), now = () => clock.now;
  const hash = () => [...database.data].filter(([key]) => /^site:history:[\w-]{43}$/u.test(key)).map(([, { value }]) => value).filter(value => Object.keys(value).length);
  return {
    clock, database, hash,
    history: createHistoryService({ store: createRedisHistoryStore(redis, "site"), secret, now }),
    records: createActivityService({ store: createRedisActivityStore(redis, "site"), secret, now }),
  };
}

test("nothing is stored before the person agrees, and from then on it is, without another switch", async t => {
  const { history, records, hash, database } = start(t);
  assert.equal(await history.save(7, "check", id, "private text"), "agree");
  assert.deepEqual([await history.list(7), hash()], [{ saving: "agree", ...EMPTY }, []]);
  assert.equal(await records.agree({ id: 7 }), "saving");
  assert.equal(await history.save(7, "check", id, "private text"), "saved");
  const { saving, checks } = await history.list(7);
  assert.deepEqual([saving, checks], ["on", [{ id, at: START, text: "private text" }]]);

  // The same account after the policy has changed: what is there stays readable, but nothing new is saved.
  const people = database.data.get("site:people:accounts").value, [key] = Object.keys(people);
  people[key] = people[key].replace(/^2/u, "1");
  assert.equal(await history.save(7, "check", "bbbbbbbb-2222", "more"), "agree");
  assert.equal(await history.switchOn(7), false);
  assert.deepEqual(await history.list(7).then(({ saving, checks }) => [saving, checks.length]), ["agree", 1]);
  // Deleting never needs an agreement.
  await history.switchOff(7);
  assert.deepEqual([await history.list(7), people[key].slice(0, 2)], [{ saving: "agree", ...EMPTY }, "1|"]);
});

test("switching off deletes everything and stays off, also when the person agrees once more", async t => {
  const { clock, history, records, hash } = start(t);
  await records.agree({ id: 7, name: "Dilnoza" });
  await history.save(7, "check", id, "private text");
  await history.switchOff(7);
  assert.deepEqual([await history.list(7), hash()], [{ saving: "off", ...EMPTY }, []]);
  assert.equal(await history.save(7, "check", id, "private text"), "off");
  clock.now += DAY;
  assert.equal(await records.agree({ id: 7 }), "not-saving");
  assert.equal(await history.save(7, "check", id, "private text"), "off");
  assert.equal(await history.switchOn(7), true);
  assert.equal(await history.save(7, "check", id, "private text"), "saved");
  const { account } = await records.records(7);
  assert.deepEqual([account.agreed, account.person.name, account.saving], [START, "Dilnoza", true], "the switch changes nothing else of the account");
});

test("items are encrypted, private to their person, and removed with the switch", async t => {
  const { history, records, database, hash } = start(t);
  await records.agree({ id: 7 });
  await records.agree({ id: 8 });
  assert.equal(await history.save(7, "check", id, "  private text "), "saved");
  const stored = JSON.stringify([...database.data]);
  for (const plain of ["private text", "history-user", '"7"', ":7"]) assert.ok(!stored.includes(plain), plain);
  assert.deepEqual((await history.list(7)).checks.map(item => item.text), ["private text"]);
  assert.deepEqual((await history.list(8)).checks, []);
  // A value moved to another person or to another field does not open.
  await history.save(8, "check", "bbbbbbbb-2222", "another text");
  const [first, second] = hash();
  second[`check:${id}`] = first[`check:${id}`];
  first["check:cccccccc-3333"] = first[`check:${id}`];
  assert.deepEqual((await history.list(8)).checks.map(item => item.text), ["another text"]);
  assert.deepEqual((await history.list(7)).checks.map(item => item.id), [id]);
});

test("every item ends 30 days after it was saved, also one that had no end of its own", async t => {
  const { clock, history, records, database, hash } = start(t);
  await records.agree({ id: 7 });
  await history.save(7, "check", id, "old");
  const [[key, item]] = [...database.data].filter(([name]) => /^site:history:[\w-]{43}$/u.test(name));
  item.ends = {};
  clock.now += DAY;
  await history.save(7, "check", "bbbbbbbb-2222", "new");
  assert.deepEqual(database.data.get(key).ends, { "check:bbbbbbbb-2222": clock.now + HISTORY_RETENTION_SECONDS * 1000, [`check:${id}`]: START + HISTORY_RETENTION_SECONDS * 1000 });
  // One without an end that is found later is neither shown nor kept.
  item.ends = {};
  clock.now = START + HISTORY_RETENTION_SECONDS * 1000;
  assert.deepEqual((await history.list(7)).checks.map(({ text }) => text), ["new"]);
  assert.deepEqual(hash().flatMap(Object.keys), ["check:bbbbbbbb-2222"]);
});

test("only the newest 20 checks and 5 chats stay, each kind by itself", async t => {
  const { clock, history, records } = start(t);
  await records.agree({ id: 7 });
  for (let count = 10; count < 32; count += 1) { clock.now += 1; assert.equal(await history.save(7, "check", `check-00${count}`, `text ${count}`), "saved"); }
  for (let count = 10; count < 17; count += 1) { clock.now += 1; assert.equal(await history.save(7, "chat", `chat-000${count}`, [turn(`q${count}`)]), "saved"); }
  const { checks, chats } = await history.list(7);
  assert.deepEqual([checks.length, checks[0].text, checks.at(-1).text], [20, "text 31", "text 12"]);
  assert.deepEqual([chats.length, chats[0].turns[0].question, chats.at(-1).turns[0].question], [5, "q16", "q12"]);
});

test("the site's owner may read only what was first saved after the person agreed to it", async t => {
  const { clock, database, history, records, hash } = start(t);
  await records.agree({ id: 7 });
  await history.save(7, "check", id, "old check");
  await history.save(7, "chat", id, [turn("old question")]);
  // As they were stored before this policy: with one time only.
  const [items] = hash();
  for (const [field, value] of Object.entries(items)) items[field] = value.split("|").toSpliced(1, 1).join("|");
  clock.now += DAY;
  const agreed = clock.now;
  await history.save(7, "check", "bbbbbbbb-2222", "new check");
  await history.save(7, "chat", id, [turn("old question"), turn("the same chat goes on")]);
  await history.save(7, "chat", "bbbbbbbb-2222", [turn("new question")]);
  assert.deepEqual((await history.list(7)).chats.map(({ turns }) => turns.length).sort(), [1, 2], "the person sees everything");
  const readable = await history.readable(7, agreed);
  assert.deepEqual([readable.checks.map(({ text }) => text), readable.chats.map(({ turns }) => turns[0].question), readable.closed], [["new check"], ["new question"], 2]);
  assert.deepEqual(await history.readable(7, Infinity), { ...EMPTY, closed: 4 }, "somebody who agreed only to an older policy");
  assert.ok(!JSON.stringify([...database.data]).includes("question"));
});

test("a chat grows by its newest turn, whatever else the browser sends", async t => {
  const { clock, history, records } = start(t);
  await records.agree({ id: 7 });
  const chatsNow = async () => (await history.list(7)).chats.map(({ turns }) => turns.map(({ question }) => question));
  assert.equal(await history.save(7, "chat", id, [turn("asked before signing in"), turn("first")]), "saved");
  clock.now += 1_000;
  assert.equal(await history.save(7, "chat", id, [turn("asked before signing in"), turn("first"), turn("second")]), "saved");
  assert.deepEqual(await chatsNow(), [["first", "second"]]);
  // Deleted in another tab: the open one starts again and does not bring the old turns back.
  await history.remove(7, "chat", id);
  clock.now += 1_000;
  await history.save(7, "chat", id, [turn("first"), turn("second"), turn("third")]);
  assert.deepEqual(await chatsNow(), [["third"]]);
});

test("a chat that changed or was deleted while a save was on its way is not written over", async t => {
  const { clock, database, history, records } = start(t);
  await records.agree({ id: 7 });
  await history.save(7, "chat", id, [turn("first")]);
  const between = async work => {
    clock.now += 1_000;
    const fetch = globalThis.fetch;
    let done = false;
    // The database answers what is stored, and only then something else happens to it.
    globalThis.fetch = async (url, init) => {
      const answer = await fetch(url, init);
      if (!done && init.body.includes("hget")) { done = true; await work(); }
      return answer;
    };
    try { return await history.save(7, "chat", id, [turn("late")]); } finally { globalThis.fetch = fetch; }
  };
  assert.equal(await between(() => history.save(7, "chat", id, [turn("second")])), "changed");
  assert.deepEqual((await history.list(7)).chats[0].turns.map(({ question }) => question), ["first", "second"]);
  assert.equal(await between(() => history.remove(7, "chat", id)), "changed");
  assert.deepEqual((await history.list(7)).chats, []);
  assert.equal(await between(() => records.end(7)), "agree", "the account was deleted meanwhile");
  assert.ok(!database.commands.some(([command]) => command === "SCAN"));
});

test("when the history has no room for one more person, that is said and nobody loses theirs", async t => {
  const { clock, history, records } = start(t);
  for (let person = 1; person <= MAX_HISTORY_USERS; person += 1) { await records.agree({ id: person }); await history.save(person, "check", id, "text"); }
  await records.agree({ id: 9_999 });
  assert.equal((await history.list(9_999)).saving, "full");
  assert.equal(await history.save(9_999, "check", id, "text"), "full");
  assert.deepEqual((({ saving, checks }) => [saving, checks.length])(await history.list(1)), ["on", 1]);
  assert.equal(await history.save(1, "check", "bbbbbbbb-2222", "text"), "saved");
  await history.clear(1);
  assert.equal(await history.save(9_999, "check", id, "text"), "saved", "a place that became free");
  assert.equal((await history.list(1)).saving, "full");
  clock.now += HISTORY_RETENTION_SECONDS * 1000;
  assert.equal(await history.save(1, "check", id, "text"), "saved", "nobody has saved anything for 30 days");
});

test("invalid items are refused and long chats are trimmed from the oldest turn", async t => {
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
  const { history, records, database } = start(t);
  await records.agree({ id: 7 });
  database.commands.length = 0;
  assert.equal(await history.save(7, "check", "short", "text"), "invalid");
  assert.equal(await history.save(7, "chat", id, []), "invalid");
  assert.deepEqual(database.commands, []);
});

test("each account keeps one avatar that no other account has", async t => {
  const { history, records, database } = start(t);
  assert.equal(await history.avatar(7), null, "a picture is stored for good, so not without the agreement");
  assert.deepEqual([...database.data.keys()], []);
  for (const id of [7, ...Array.from({ length: 100 }, (_, index) => 100 + index)]) await records.agree({ id });
  const first = await history.avatar(7);
  assert.match(first, /^[a-z0-9-]+(\.[a-z0-9-]+){5}$/u);
  await history.switchOff(7);
  await history.clear(7);
  assert.equal(await history.avatar(7), first);
  const others = await Promise.all(Array.from({ length: 100 }, (_, index) => history.avatar(100 + index)));
  assert.equal(new Set([first, ...others]).size, 101);
});

test("deleting the account removes the history and the picture, and frees the picture for others", async t => {
  const { history, records, database } = start(t);
  await records.agree({ id: 7 });
  await history.save(7, "check", id, "text");
  const code = await history.avatar(7), users = () => Object.keys(database.data.get("site:history:users").value);
  assert.equal(users().length, 1);
  await history.forget(7);
  assert.deepEqual([(await history.list(7)).checks, users(), database.data.get("site:history:avatars").value, database.data.get("site:history:avatars-used").value], [[], [], {}, {}]);
  assert.notEqual(code, null);
  await history.forget(7);
  assert.deepEqual(await history.list(7), { saving: "on", ...EMPTY }, "somebody without a picture");
  // Another tab was reading the account while it was being deleted.
  await records.end(7);
  assert.equal(await history.avatar(7), null);
  assert.deepEqual([database.data.get("site:history:avatars").value, database.data.get("site:history:avatars-used").value], [{}, {}]);
});

test("a database that gives an item no end of its own is written down, without personal data", async t => {
  const { database, history, records } = start(t);
  await records.agree({ id: 7 });
  const said = t.mock.method(console, "error", () => undefined);
  let answer = 1;
  globalThis.fetch = async (url, init) => init.body.includes("rufact-history-save") ? Response.json([{ result: answer }]) : database.fetch(url, init);
  assert.equal(await history.save(7, "check", id, "text"), "saved");
  assert.equal(said.mock.callCount(), 0);
  answer = 2;
  assert.equal(await history.save(7, "check", id, "text"), "saved");
  assert.deepEqual(said.mock.calls.map(call => call.arguments), [["The database gave a history item no end of its own."]]);
  // An account's row without an end would keep a name for good, so there it is an error.
  globalThis.fetch = async (url, init) => init.body.includes("rufact-history-switch") ? Response.json([{ result: -1 }]) : database.fetch(url, init);
  await assert.rejects(history.switchOn(7), /no end/u);
});
