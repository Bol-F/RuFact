// Tries the storage of records, ended sign-ins and history on the real database, with made-up people under a random name.
// The unit tests run without a database, so only this shows that the database knows the commands that give each record its
// own end. It prints whether it worked and never a credential. See docs/ADMIN.md.
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Redis } from "@upstash/redis";
import { createEndedSessions, sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { createHistoryService } from "#src/modules/account/application/history-service.ts";
import { HISTORY_RETENTION_SECONDS } from "#src/modules/account/domain/history-payload.ts";
import { createRedisEndedSessionStore } from "#src/modules/account/infrastructure/ended-session-store.ts";
import { createRedisHistoryStore } from "#src/modules/account/infrastructure/history-store.ts";
import { SESSION_MAX_AGE_SECONDS } from "#src/modules/account/domain/session-ticket.ts";
import { newSession } from "#src/modules/account/server/session.ts";
import { createActivityService } from "#src/modules/activity/application/activity-service.ts";
import { AGREED } from "#src/modules/account/application/account-row.ts";
import { ACCOUNT_MS, ENTRY_MS } from "#src/modules/activity/domain/activity.ts";
import { ACTIVITY_RECORD_SCRIPT, createRedisActivityStore } from "#src/modules/activity/infrastructure/activity-store.ts";
import { credentialsFromEnvironment, DiagnosticError, requireDiagnostic, safeErrorClass } from "./check-support-store.mjs";

/** Lets only commands through whose keys all start with this run's own random name, and remembers those keys. */
export function guardFetch(send, namespace, touched) {
  const keysOf = ([name, ...args]) => {
    const command = String(name).toUpperCase();
    if (command === "EVAL") return args.slice(2, 2 + Number(args[1]));
    return ["DEL", "EXISTS", "MGET"].includes(command) ? args : args.slice(0, 1);
  };
  return (url, init) => {
    const body = JSON.parse(init.body);
    for (const command of Array.isArray(body[0]) ? body : [body]) {
      const keys = keysOf(command);
      if (!keys.length || !keys.every(key => String(key).startsWith(`${namespace}:`))) throw new DiagnosticError("UnsafeDiagnosticKey");
      for (const key of keys) touched.add(key);
    }
    return send(url, init);
  };
}

const PHONE = { kind: "phone", system: "Android", browser: "Chrome", model: "Synthetic" };
const VISIT = { place: { ip: "203.0.113.7", country: "UZ" }, device: PHONE, locale: "uz", page: "/" };
const pause = ms => new Promise(done => { setTimeout(done, ms); });

async function tryEverything(redis, namespace, check, historyKey) {
  const secret = randomBytes(32).toString("hex"), now = Date.now;
  const records = createActivityService({ store: createRedisActivityStore(redis, namespace), secret, now });
  const sessions = createEndedSessions({ store: createRedisEndedSessionStore(redis, namespace), secret, now });
  const history = createHistoryService({ store: createRedisHistoryStore(redis, namespace), secret, now });
  const [id, stranger] = [1, 2], started = now() - 60_000;
  const accounts = `${namespace}:people:accounts`, account = records.keyOf(id), log = `${namespace}:people:log:${account}`;
  const last = `${namespace}:people:last`, deleted = `${namespace}:people:deleted`;
  const endsWithin = async (key, fields, most) => (await redis.hpttl(key, fields)).every(left => left > most - 120_000 && left <= most);

  const item = "synthetic-item", save = text => history.save(id, "check", item, text);
  check("nothing is saved before the agreement", await save("Synthetic text") === "agree" && !await history.switchOn(id));
  check("coming back without a new tick starts no account", await records.agree({ id }, true) === "none" && await redis.exists(accounts) === 0);
  check("a person who agrees is stored, with saving switched on", await records.agree({ id, name: "Synthetic", username: "synthetic" }) === "saving");
  check("the person's line has its own end", await endsWithin(accounts, [account], ACCOUNT_MS));
  const ticket = { ...newSession(id, now()), started };
  check("a visit is stored", await records.visit(ticket, VISIT) === "stored");
  check("pages of the same visit are not stored again", await records.visit(ticket, VISIT) === "recent");
  check("an action is stored", await records.action(id, "check") === "stored");
  const seen = await records.records(id);
  check("everything reads back as it was written", seen.account?.person.name === "Synthetic" && seen.visits.length === 1 && seen.visits[0].place.ip === VISIT.place.ip &&
    seen.actions.length === 1 && seen.signIns.length === 1 && seen.signIns[0].started === started && Math.abs(now() - seen.visits[0].at) < 120_000);
  const fields = await redis.hkeys(log), browsers = fields.filter(field => field.startsWith("s"));
  check("visits and actions have their own end", await endsWithin(log, fields.filter(field => !browsers.includes(field)), ENTRY_MS));
  check("browsers have their own end", await endsWithin(log, browsers, ACCOUNT_MS));
  check("nothing is stored about a person who did not agree", await records.action(stranger, "check") === "unknown" && await redis.exists(`${namespace}:people:log:${records.keyOf(stranger)}`) === 0);
  check("the last place has its own end", await endsWithin(last, [account], ENTRY_MS));

  check("a history item is saved", await save("Synthetic text") === "saved");
  check("a history item reads back", (await history.list(id)).checks[0]?.text === "Synthetic text");
  check("the site's owner may read what was saved after the agreement", (await history.readable(id, seen.account.agreed)).checks.length === 1 && (await history.readable(id, now() + 60_000)).closed === 1);
  const itemKey = historyKey();
  check("a history item has its own end", await endsWithin(itemKey, [`check:${item}`], HISTORY_RETENTION_SECONDS * 1000));
  await history.switchOff(id);
  check("switching saving off deletes the texts and stays off", await redis.exists(itemKey) === 0 && await save("Synthetic text") === "off" && await records.agree({ id }) === "not-saving");
  check("the person's line keeps its end after a switch", await endsWithin(accounts, [account], ACCOUNT_MS));
  const picture = await history.avatar(id);
  check("an account has one picture that stays, and nobody gets one without the agreement", Boolean(picture) && await history.avatar(id) === picture && await history.avatar(stranger) === null);
  check("coming back without a new tick renews the agreement", await records.agree({ id }, true) === "not-saving" && await endsWithin(accounts, [account], ACCOUNT_MS));
  check("saving can be switched on again", await history.switchOn(id) && await save("Synthetic text") === "saved");

  // The same script with small limits: at most two actions and two browsers, and an end after a second.
  const small = (field, browser) => redis.eval(ACTIVITY_RECORD_SCRIPT, [accounts, log, last],
    [account, AGREED, now(), field, "synthetic", browser, browser && "synthetic", "", "", 0, 1_000, ACCOUNT_MS, 0, 2, 2, 2]);
  for (const field of ["azz1", "azz2", "azz3"]) check("a short record is stored", await small(field, "") === 1);
  // The second browser only signs in. That is a use too, although it has no visit.
  await pause(50);
  check("a second browser is stored", await small("azz3", "ssecond") === 1);
  await pause(50);
  check("a third browser is stored", await small("vzz1", "sthird") === 1);
  const left = await redis.hkeys(log);
  check("a full list drops the oldest", ["azz2", "azz3"].every(field => left.includes(field)) && left.filter(field => field.startsWith("a")).length === 2);
  check("a full list of browsers drops the one unused longest", left.filter(field => field.startsWith("s")).sort().join() === "ssecond,sthird");
  await pause(1_600);
  check("a record is gone when its time is up", !(await redis.hkeys(log)).some(field => field.includes("zz")));
  check("the list of accounts reads back", (await records.accounts()).length === 1);

  await records.visit({ ...newSession(id, now()), started }, VISIT);
  await records.end(id);
  await history.forget(id);
  const after = await records.records(id);
  check("deleting keeps the records for the owner and nothing else", after.account === null && after.deleted?.person.name === "Synthetic" && after.visits.length > 0 && after.signIns.length === 0 && await redis.exists(accounts, itemKey) === 0);
  check("a deleted account has its own end", await endsWithin(deleted, [account], ENTRY_MS));
  check("nothing more is stored about a deleted account", await records.action(id, "check") === "unknown" && await save("Synthetic text") === "agree");
  check("erasing removes the rest", await records.erase(account) && await redis.exists(accounts, log, last, deleted) === 0);

  const others = [1, 2, 3].map(() => ({ ...newSession(id, now()), started }));
  check("a sign-in ends, once", await sessions.end(sessionKey(others[0].number)) && !await sessions.end(sessionKey(others[0].number)));
  check("only that sign-in has ended", await sessions.isEnded(others[0]) && !await sessions.isEnded(others[1]));
  check("all others end and one stays", await sessions.endOthers(others[1]) && await sessions.isEnded(others[2]) && !await sessions.isEnded(others[1]));
  check("an ended sign-in cannot end the others", !await sessions.endOthers(others[0]) && !await sessions.isEnded(others[1]));
  await sessions.endAll(id);
  check("every sign-in ends, and a later one counts", await sessions.isEnded(others[1]) && !await sessions.isEnded({ ...newSession(id, now()), started: now() + 60_000 }));
  const ending = await redis.ttl(`${namespace}:ended:${sessionKey(others[0].number)}`);
  check("an ending is forgotten when no cookie can be that old", ending > SESSION_MAX_AGE_SECONDS - 120 && ending <= SESSION_MAX_AGE_SECONDS);
}

export async function runRecordsStoreDiagnostic({ args = [], env = {} } = {}) {
  let checksPassed = 0, cleanup = "not-required", last = "the start", problem;
  const check = (what, worked) => {
    if (!worked) throw Object.assign(new DiagnosticError("DiagnosticAssertionError"), { what });
    checksPassed += 1;
    last = what;
  };
  const touched = new Set(), send = globalThis.fetch;
  let redis;
  try {
    requireDiagnostic(args.every(arg => arg === "--live-redis") && args.length <= 1, "InvalidDiagnosticArguments");
    if (!args.length) return { status: "skipped", checksPassed, cleanup };
    const namespace = `rufact-records-diagnostic-${randomBytes(24).toString("hex")}`;
    redis = new Redis({ ...credentialsFromEnvironment(env), retry: false, signal: () => AbortSignal.timeout(5_000), enableTelemetry: false });
    globalThis.fetch = guardFetch(send, namespace, touched);
    await tryEverything(redis, namespace, check, () => [...touched].find(name => name.startsWith(`${namespace}:history:`) && !/:(?:users|avatars|avatars-used)$/u.test(name)));
  } catch (error) {
    problem = error?.what ? `not true: ${error.what}` : `${safeErrorClass(error)} after: ${last}`;
  } finally {
    // Only the keys this run has used itself; no search, no pattern.
    if (redis && touched.size) {
      const keys = [...touched];
      try {
        await redis.del(...keys);
        cleanup = await redis.exists(...keys) === 0 ? "complete" : "incomplete";
      } catch { cleanup = "incomplete"; }
    }
    globalThis.fetch = send;
  }
  return { status: problem || cleanup === "incomplete" ? "failed" : "passed", checksPassed, cleanup, ...(problem && { problem }) };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const report = await runRecordsStoreDiagnostic({ args: process.argv.slice(2), env: process.env });
  process.stdout.write(`${JSON.stringify(report)}\n`);
  process.exitCode = report.status === "failed" ? 1 : 0;
}
