import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { guardFetch, runRecordsStoreDiagnostic } from "../../../scripts/check-records-store.mjs";

const env = { KV_REST_API_URL: "https://fake.upstash.io", KV_REST_API_TOKEN: "not-a-real-token" };

test("without the explicit switch the check asks nobody", async t => {
  t.mock.method(globalThis, "fetch", () => assert.fail("a request was sent"));
  assert.deepEqual(await runRecordsStoreDiagnostic({ env }), { status: "skipped", checksPassed: 0, cleanup: "not-required" });
  assert.equal((await runRecordsStoreDiagnostic({ args: ["--all"], env })).status, "failed");
  for (const url of [undefined, "http://fake.upstash.io", "https://upstash.io.evil.example"]) {
    const report = await runRecordsStoreDiagnostic({ args: ["--live-redis"], env: { ...env, KV_REST_API_URL: url } });
    assert.deepEqual([report.status, report.cleanup], ["failed", "not-required"]);
  }
});

test("a command may touch only keys under this run's own name", () => {
  const touched = new Set(), sent = [];
  const send = guardFetch((url, init) => sent.push(JSON.parse(init.body)), "own", touched);
  const ask = command => send("https://fake.upstash.io", { body: JSON.stringify(command) });
  ask(["eval", "return 1", 2, "own:a", "own:b", "an argument"]);
  ask([["HGET", "own:c", "field"], ["DEL", "own:a", "own:d"]]);
  assert.deepEqual([...touched], ["own:a", "own:b", "own:c", "own:d"]);
  for (const bad of [["GET", "site:people:accounts"], ["DEL", "own:a", "site:holidays"], ["EVAL", "return 1", 2, "own:a", "site:x"], ["EVAL", "return 1", 0], ["FLUSHALL"], ["SCAN", 0],
    [["GET", "own:a"], ["GET", "ownsite:a"]]]) assert.throws(() => ask(bad), { name: "UnsafeDiagnosticKey" }, JSON.stringify(bad));
  assert.equal(sent.length, 2);
});

test("a database that cannot give a record its own end is reported, and the run cleans up after itself", async t => {
  const commands = [];
  const fetch = (url, init) => {
    const body = JSON.parse(init.body), many = Array.isArray(body[0]);
    const answers = (many ? body : [body]).map(([name, ...args]) => {
      commands.push([String(name).toUpperCase(), ...args]);
      return { result: String(name).toUpperCase() === "EVAL" ? -1 : 0 };
    });
    return Promise.resolve(Response.json(many ? answers : answers[0]));
  };
  t.mock.method(globalThis, "fetch", fetch);
  const before = globalThis.fetch;
  const report = await runRecordsStoreDiagnostic({ args: ["--live-redis"], env });
  assert.deepEqual(report, { status: "failed", checksPassed: 0, cleanup: "complete", problem: "RedisDiagnosticError after: the start" });
  assert.deepEqual(commands.map(([name]) => name), ["EVAL", "EVAL", "DEL", "EXISTS"], "the save before the agreement, and the switch that needs an end");
  const removed = commands[2].slice(1);
  assert.ok(removed.every(key => /^rufact-records-diagnostic-[0-9a-f]{48}:(?:people:accounts|history:.+)$/u.test(key)) && removed.some(key => key.endsWith(":people:accounts")), String(removed));
  assert.deepEqual(commands[3].slice(1), removed);
  assert.doesNotMatch(JSON.stringify(report), /token|upstash\.io/u);
  assert.equal(globalThis.fetch, before, "the guard is taken away again");
});
