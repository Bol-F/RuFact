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
import { ACCOUNT_MS, ENTRY_MS, NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";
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

async function tryEverything(redis, namespace, check) {
  const secret = randomBytes(32).toString("hex"), now = Date.now;
  const records = createActivityService({ store: createRedisActivityStore(redis, namespace), secret, now });
  const sessions = createEndedSessions({ store: createRedisEndedSessionStore(redis, namespace), secret, now });
  const history = createHistoryService({ store: createRedisHistoryStore(redis, `${namespace}:history:`), secret, now });
  const [id, stranger] = [1, 2], started = now() - 60_000;
  const accounts = `${namespace}:people:accounts`, account = records.keyOf(id), log = `${namespace}:people:log:${account}`;
  const endsWithin = async (key, fields, most) => (await redis.hpttl(key, fields)).every(left => left > most - 120_000 && left <= most);

  check("a person who agrees is stored", await records.agree({ id, name: "Synthetic", username: "synthetic" }));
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

  // The same script with small limits: at most two actions and two browsers, and an end after a second.
  const small = (field, browser) => redis.eval(ACTIVITY_RECORD_SCRIPT, [accounts, log],
    [account, String(NOTICE_VERSION), now(), field, "synthetic", browser, browser && "synthetic", "", 1_000, ACCOUNT_MS, 0, 2, 2, 2]);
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
  await records.forget(id);
  check("deleting removes everything", await redis.exists(accounts, log) === 0);

  const others = [1, 2, 3].map(() => ({ ...newSession(id, now()), started }));
  check("a sign-in ends, once", await sessions.end(sessionKey(others[0].number)) && !await sessions.end(sessionKey(others[0].number)));
  check("only that sign-in has ended", await sessions.isEnded(others[0]) && !await sessions.isEnded(others[1]));
  check("all others end and one stays", await sessions.endOthers(others[1]) && await sessions.isEnded(others[2]) && !await sessions.isEnded(others[1]));
  check("an ended sign-in cannot end the others", !await sessions.endOthers(others[0]) && !await sessions.isEnded(others[1]));
  await sessions.endAll(id);
  check("every sign-in ends, and a later one counts", await sessions.isEnded(others[1]) && !await sessions.isEnded({ ...newSession(id, now()), started: now() + 60_000 }));
  const ending = await redis.ttl(`${namespace}:ended:${sessionKey(others[0].number)}`);
  check("an ending is forgotten when no cookie can be that old", ending > SESSION_MAX_AGE_SECONDS - 120 && ending <= SESSION_MAX_AGE_SECONDS);

  const item = "synthetic-item";
  check("history stays off until it is switched on", await history.save(id, "check", item, "Synthetic text") === "off");
  await history.enable(id);
  check("a history item is saved", await history.save(id, "check", item, "Synthetic text") === "saved");
  check("a history item reads back", (await history.list(id)).checks[0]?.text === "Synthetic text");
  return { history, id, itemEnd: key => endsWithin(key, [`check:${item}`], HISTORY_RETENTION_SECONDS * 1000) };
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
    const { history, id, itemEnd } = await tryEverything(redis, namespace, check);
    const key = [...touched].find(name => name.startsWith(`${namespace}:history:`) && !/:(?:users|avatars|avatars-used)$/u.test(name));
    check("a history item has its own end", await itemEnd(key));
    await history.forget(id);
    check("deleting removes the history", await redis.exists(key) === 0);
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
