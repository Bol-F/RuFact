import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { createEndedSessions, sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { createSessionCheck } from "#src/modules/account/application/session-check.ts";
import { createMemoryEndedSessionStore, createRedisEndedSessionStore } from "#src/modules/account/infrastructure/ended-session-store.ts";
import { issueSession, newSession, readTicket } from "#src/modules/account/server/session.ts";

const secret = "test-only-session-secret-with-32-bytes!!";
const START = 1_800_000_000_000;
const HOUR = 3_600_000;

function sessionsAt(clock = { now: START }, store = createMemoryEndedSessionStore()) {
  const sessions = createEndedSessions({ store, secret, now: () => clock.now });
  return { clock, store, sessions, signIn: (id = 7) => newSession(id, clock.now) };
}

test("ending one sign-in ends every copy of its cookie and nothing else", async () => {
  const { clock, sessions, signIn } = sessionsAt();
  const phone = signIn(), computer = signIn(), other = signIn(8);
  await sessions.end(sessionKey(phone.number));
  assert.deepEqual(await Promise.all([phone, computer, other].map(sessions.isEnded)), [true, false, false]);
  // A cookie that was renewed while the sign-in was being ended is still the ended sign-in.
  clock.now += 48 * HOUR;
  assert.equal(await sessions.isEnded(readTicket(issueSession(phone, clock.now, secret), clock.now, secret)), true);
  for (let count = 0; count < 500; count += 1) await sessions.end(sessionKey(signIn().number));
  assert.deepEqual(await Promise.all([phone, computer].map(sessions.isEnded)), [true, false], "however many follow, none comes back");
});

test("ending the others keeps this browser and lets the person sign in again", async () => {
  const { clock, sessions, signIn } = sessionsAt();
  const old = signIn();
  clock.now += HOUR;
  const here = signIn(), sameMoment = signIn(), other = signIn(8);
  assert.equal(await sessions.endOthers(here), true);
  assert.deepEqual(await Promise.all([old, here, sameMoment, other].map(sessions.isEnded)), [true, false, true, false]);
  clock.now += 1_000;
  const later = signIn();
  assert.equal(await sessions.isEnded(later), false);

  // Whoever was signed out by that cannot turn it round, and what was ended stays ended when it happens again.
  assert.equal(await sessions.endOthers(old), false);
  assert.equal(await sessions.isEnded(here), false);
  assert.equal(await sessions.endOthers(later), true);
  assert.deepEqual(await Promise.all([here, later, old].map(sessions.isEnded)), [true, false, true]);
  await sessions.end(sessionKey(later.number));
  assert.equal(await sessions.endOthers(later), false, "a sign-in that was ended by itself has no say either");

  clock.now += 1_000;
  const last = signIn();
  await sessions.endAll(7);
  assert.deepEqual(await Promise.all([later, last, other].map(sessions.isEnded)), [true, true, false]);
  clock.now -= 5_000;
  await sessions.endAll(7);
  assert.equal(await sessions.isEnded(last), true, "a clock that runs behind takes nothing back");
});

test("an ordinary sign-out leaves nothing in the database that points to a person or a time", async () => {
  const calls = [];
  const redis = {
    mget: async (...keys) => { calls.push(["mget", ...keys]); return keys.map(() => null); },
    set: async (...call) => { calls.push(["set", ...call]); return "OK"; },
    eval: async (script, keys, args) => { calls.push([script.match(/-- (\S+)/u)[1], keys, args]); return 1; },
  };
  const { clock, sessions, signIn } = sessionsAt({ now: START }, createRedisEndedSessionStore(redis, "site"));
  const ticket = signIn(777_123_456);
  assert.equal(await sessions.isEnded(ticket), false);
  await sessions.end(sessionKey(ticket.number));
  assert.equal(await sessions.endOthers(ticket), true);
  await sessions.endAll(ticket.id);
  const [, every, one] = calls[0], year = 400 * 24 * 3600;
  assert.match(one, /^site:ended:[A-Za-z0-9_-]{43}$/u);
  assert.match(every, /^site:ended-all:[A-Za-z0-9_-]{43}$/u);
  assert.deepEqual(calls, [
    ["mget", every, one],
    ["set", one, 1, { ex: year, nx: true }],
    ["rufact-sessions-end-all-v1", [every, one], [clock.now, one.slice("site:ended:".length), ticket.started, year]],
    ["rufact-sessions-end-all-v1", [every], [clock.now, "", 0, year]],
  ]);
  assert.ok(!JSON.stringify(calls).includes("777123456") && !JSON.stringify(calls).includes(ticket.number));

  const own = one.slice("site:ended:".length);
  for (const [answer, ended] of [[[null, 1], true], [[`${ticket.started}|`, null], true], [[`${ticket.started}|${own}`, null], false],
    [[`${ticket.started - 1}|`, null], false], [["nonsense", null], false], [[`${ticket.started}|${own}`, 1], true]]) {
    redis.mget = async () => answer;
    assert.equal(await sessions.isEnded(ticket), ended, JSON.stringify(answer));
  }
});

test("a route learns whether somebody is in, out, too fast, or cannot be known", async () => {
  const { sessions, signIn } = sessionsAt();
  const ticket = signIn(), ended = signIn();
  await sessions.end(sessionKey(ended.number));
  let asked = 0, allowed = true, database = { ...sessions, openNumbers: (...found) => { asked += 1; return sessions.openNumbers(...found); } };
  const limited = [];
  const { check, end } = createSessionCheck({ ended: () => database, allow: found => { limited.push(found.number); return allowed; } });
  assert.deepEqual(await check(null), { state: "out" });
  assert.equal(asked, 0);
  assert.deepEqual(await check(ticket), { state: "in", ticket });
  assert.deepEqual([await check(ended), await check(ended), await check(ended)], [{ state: "out" }, { state: "out" }, { state: "out" }]);
  assert.equal(asked, 2, "an ended cookie costs one question, not one for every request");
  assert.deepEqual(limited, [ticket.number, ended.number], "each question is counted");
  allowed = false;
  assert.deepEqual(await check(ticket), { state: "busy" });
  assert.equal(asked, 2);
  allowed = true;

  const turns = [], take = (counts = true) => () => ({ count: async () => { turns.push("counted"); return counts; }, giveBack: () => turns.push("given back") });
  assert.deepEqual([await check(ticket, take()), await check(ticket, take(false)), await check(ticket, () => null)], [{ state: "in", ticket }, { state: "busy" }, { state: "busy" }]);
  assert.deepEqual([turns, asked], [["counted", "counted"], 4], "without a turn nothing is asked");
  const gone = signIn();
  await sessions.end(sessionKey(gone.number));
  turns.length = 0;
  assert.deepEqual([await check(gone, take()), ...turns], [{ state: "out" }, "given back"], "an ended sign-in uses up nobody's day");
  allowed = false;
  turns.length = limited.length = 0;
  assert.deepEqual([await check(ticket, take()), ...turns, ...limited], [{ state: "in", ticket }, "counted"], "a turn has a limit of its own");
  allowed = true;
  database = { ...sessions, openNumbers: async () => { throw new Error("down"); } };
  assert.deepEqual(await check(ticket), { state: "silent" });
  assert.equal(await end(ticket), "ended", "signing out needs no answer about the past");
  database = null;
  const last = signIn();
  assert.deepEqual([await check(last), await end(last)], [{ state: "silent" }, "failed"], "a sign-out that was not stored says so");
});

test("requests of the same moment share one question about their account, and nobody gets an answer older than themselves", async () => {
  const { sessions, signIn } = sessionsAt();
  const ticket = signIn(), other = signIn(), somebody = signIn(8), waiting = [];
  let asked = 0, broken = false;
  const { check } = createSessionCheck({ allow: () => true, ended: () => ({ ...sessions, openNumbers: async (id, found) => {
    asked += 1;
    assert.ok(found.every(ticket => ticket.id === id));
    const answer = await sessions.openNumbers(id, found);
    await new Promise(resolve => waiting.push(resolve));
    if (broken) throw new Error("no answer");
    return answer;
  } }) });
  const next = () => new Promise(resolve => setImmediate(resolve)), answer = async () => { await next(); waiting.shift()(); await next(); };
  const states = async answers => [...new Set((await Promise.all(answers)).map(({ state }) => state))];

  const first = [check(ticket), check(ticket)];
  await next();
  // Their question is on its way and has found nothing. Now the sign-in ends, and more requests come.
  await sessions.end(sessionKey(ticket.number));
  const later = Array.from({ length: 50 }, () => check(ticket)), elsewhere = Array.from({ length: 50 }, () => check(other));
  await next();
  assert.equal(asked, 1);
  await answer();
  // Now the second question is on its way, about both sign-ins. Whoever comes waits for the third, which is not asked yet.
  const last = check(ticket);
  await next();
  assert.equal(asked, 2, "one for all sign-ins of the account");
  const stranger = check(somebody);
  await next();
  assert.equal(asked, 3, "another account waits for nobody");
  for (let count = 0; count < 3; count += 1) await answer();
  assert.deepEqual([await states(first), await states(later), await states([last]), await states(elsewhere), asked], [["in"], ["out"], ["out"], ["in"], 4]);
  assert.deepEqual(await stranger, { state: "in", ticket: somebody });

  // A failure is told only to those who shared that question.
  broken = true;
  const lost = check(other);
  await next();
  const patient = check(other);
  await answer();
  broken = false;
  await answer();
  assert.deepEqual([await states([lost]), await states([patient])], [["silent"], ["in"]]);
  const again = check(other);
  await answer();
  assert.deepEqual([await states([again]), asked], [["in"], 7], "nothing is remembered about a sign-in that counts");
});

test("nobody can keep a person from signing out by using up the requests of a copied cookie", async () => {
  const { sessions, signIn } = sessionsAt();
  const ticket = signIn();
  let stored = 0;
  const { check, end } = createSessionCheck({ ended: () => ({ ...sessions, end: session => { stored += 1; return sessions.end(session); } }), allow: () => false });
  assert.deepEqual(await check(ticket), { state: "busy" });
  assert.deepEqual([await end(ticket), await end(ticket), await end(ticket)], ["ended", "before", "before"]);
  assert.equal(stored, 1, "repeating it costs no database command");
  assert.equal(await sessions.isEnded(ticket), true);
  assert.deepEqual(await check(ticket), { state: "out" });
});

test("many sign-outs of the same moment are one question, one of them has ended the sign-in, and failures take nothing away", async () => {
  const { sessions, signIn } = sessionsAt();
  const ticket = signIn(), other = signIn();
  let stored = 0, broken = true;
  const { check, end } = createSessionCheck({ allow: () => true, ended: () => ({ ...sessions, end: async session => {
    stored += 1;
    const answer = await sessions.end(session);
    await new Promise(resolve => setImmediate(resolve));
    if (broken) throw new Error("no answer");
    return answer;
  } }) });
  // Somebody with a copy tries it again and again while the database is silent.
  for (let round = 1; round <= 40; round += 1) {
    assert.deepEqual([...new Set(await Promise.all(Array.from({ length: 50 }, () => end(other))))], ["failed"]);
    assert.equal(stored, round);
  }
  broken = false;
  assert.equal(await end(ticket), "ended", "the owner's own sign-out still works");
  assert.notEqual(await end(other), "failed");

  const next = signIn();
  stored = 0;
  const first = end(next), found = check(next);
  await new Promise(resolve => queueMicrotask(resolve));
  const rest = Array.from({ length: 500 }, () => end(next));
  const answers = await Promise.all([first, ...rest]);
  assert.deepEqual([answers.filter(answer => answer === "ended").length, answers.filter(answer => answer === "before").length], [1, 500]);
  assert.ok(stored <= 2, `${stored} questions`);
  await found;
  assert.deepEqual(await check(next), { state: "out" });

  // Only copies of one cookie share the question. Two devices of an account that sign out at the same moment both end.
  const devices = [signIn(), signIn()];
  assert.deepEqual(await Promise.all(devices.map(end)), ["ended", "ended"]);
  assert.deepEqual(await Promise.all(devices.map(sessions.isEnded)), [true, true]);
});

test("an ended sign-in costs one question, also when somebody has thousands of them", async () => {
  const { sessions, signIn } = sessionsAt();
  let asked = 0;
  const { check, end } = createSessionCheck({ allow: () => true, ended: () => ({
    ...sessions, openNumbers: (...about) => { asked += 1; return sessions.openNumbers(...about); }, end: session => { asked += 1; return sessions.end(session); },
  }) });
  // An admin signs in up to 40 times a day, and a cookie lives for 400 days.
  const many = Array.from({ length: 40 * 400 }, () => signIn());
  for (const { number } of many) await sessions.end(sessionKey(number));
  for (const ticket of many) await check(ticket);
  assert.equal(asked, many.length);
  for (const ticket of many) assert.deepEqual([(await check(ticket)).state, await end(ticket)], ["out", "before"]);
  assert.equal(asked, many.length, "nothing more after that");
});

test("a list of sign-ins loses the ended ones with one question to the database", async () => {
  const { clock, sessions, signIn } = sessionsAt();
  const rows = [signIn(777), signIn(777), signIn(777)].map(({ number, started }) => ({ session: sessionKey(number), started }));
  assert.deepEqual(await sessions.stillOpen(777, []), []);
  assert.equal(await sessions.end(rows[1].session), true);
  assert.equal(await sessions.end(rows[1].session), false, "it had ended before");
  assert.deepEqual(await sessions.stillOpen(777, rows), [rows[0], rows[2]]);
  clock.now += 1_000;
  const kept = signIn(777);
  await sessions.endOthers(kept);
  const all = [...rows, { session: sessionKey(kept.number), started: kept.started }];
  assert.deepEqual(await sessions.stillOpen(777, all), [all[3]]);

  const asked = [];
  const redis = { mget: async (...keys) => { asked.push(keys); return [null, null, 1, null]; } };
  assert.deepEqual(await sessionsAt(clock, createRedisEndedSessionStore(redis, "site")).sessions.stillOpen(777, rows), [rows[0], rows[2]]);
  assert.deepEqual([asked.length, asked[0].length], [1, 4]);
});
