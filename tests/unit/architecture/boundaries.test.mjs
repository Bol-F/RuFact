import { networkGuardInstalled, takeNetworkAttempts } from "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import dgram from "node:dgram";
import dns from "node:dns";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { CHECK_CONTRACT_VERSION, CLAIM_STATUSES, CLAIM_VERDICTS, HEADLINES } from "#src/modules/verification/domain/contract.ts";
import {
  CBU_RATES_URL,
  cbuRatesBody,
  createFakeClock,
  createFakeFetch,
  createMemoryRedis,
  geminiBlockedBody,
  geminiBody,
  geminiTruncatedBody,
  hangingResponse,
  jsonResponse,
  routeFetch,
  TAVILY_ERROR_STATUSES,
  TAVILY_SEARCH_URL,
  tavilyErrorResponse,
  tavilyExtractBody,
  tavilySearchBody,
  telegramForwardedPost,
} from "../../helpers/providers.mjs";
import { placeOf, SERVER_LAYERS } from "../../helpers/architecture.mjs";
import { rel, resolveSpecifier, ROOT, specifiers, walk, withoutComments } from "../../helpers/source-tree.mjs";
import { findUnitTests, pickUnitTests } from "../../../scripts/run-unit-tests.mjs";

/** Code that only the server may load: the server layers of src/. */
const isServerFile = (file) => SERVER_LAYERS.includes(placeOf(rel(file))?.layer);
const isClientFile = (source) => /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/u.test(source);

test("client code never imports server code, directly or through other modules", () => {
  const sources = walk(path.join(ROOT, "src"));
  const clientFiles = sources.filter((file) => isClientFile(readFileSync(file, "utf8")));
  assert.ok(clientFiles.length >= 20, `only ${clientFiles.length} client files found`);
  const reached = new Set();
  for (const entry of clientFiles) {
    const seen = new Map([[entry, null]]);
    const queue = [entry];
    while (queue.length) {
      const file = queue.shift();
      for (const specifier of specifiers(readFileSync(file, "utf8"))) {
        assert.notEqual(specifier, "server-only", `${rel(file)} (reached from ${rel(entry)}) imports server-only`);
        const target = resolveSpecifier(file, specifier);
        if (!target || seen.has(target)) continue;
        seen.set(target, file);
        reached.add(rel(target));
        if (isServerFile(target)) {
          const chain = [target];
          for (let at = file; at; at = seen.get(at)) chain.unshift(at);
          assert.fail(`client import chain reaches server code: ${chain.map(rel).join(" -> ")}`);
        }
        queue.push(target);
      }
    }
  }
  // The walk really follows imports (relative, @/ and #src/) beyond the components.
  assert.ok(reached.size >= 60, `only ${reached.size} files reached from client code`);
});

test("the rules about language, sources and claims never import server code, next/* or server-only, and never read process.env", () => {
  const files = ["language", "sources", "verification"].flatMap((name) => walk(path.join(ROOT, "src", "modules", name, "domain")));
  assert.ok(files.length >= 30, `only ${files.length} files of rules`);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const specifier of specifiers(source)) {
      assert.ok(specifier !== "server-only", `${rel(file)} imports server-only`);
      assert.ok(specifier !== "next" && !specifier.startsWith("next/"), `${rel(file)} imports ${specifier}`);
      assert.ok(!specifier.startsWith("node:"), `${rel(file)} imports ${specifier}: rules stay pure`);
      const target = resolveSpecifier(file, specifier);
      if (target) assert.ok(!isServerFile(target), `${rel(file)} imports ${rel(target)}`);
    }
    assert.ok(!/\bprocess\s*\.\s*env\b/u.test(withoutComments(source)), `${rel(file)} reads process.env; take env as a parameter`);
  }
});

test("of the v2 API only its endpoint imports server-only, so tests can load the rest", () => {
  const files = walk(path.join(ROOT, "src", "modules", "verification", "server", "v2"));
  assert.ok(files.length >= 2);
  for (const file of files) {
    if (rel(file) === "src/modules/verification/server/v2/endpoint.ts") continue;
    assert.ok(!specifiers(readFileSync(file, "utf8")).includes("server-only"), `${rel(file)} imports server-only`);
  }
});

test("tests import cores, never the server-only wrapper; every unit test installs the network guard first", () => {
  const tests = findUnitTests();
  assert.ok(tests.length >= 75);
  for (const file of tests) {
    const source = readFileSync(file, "utf8");
    const all = specifiers(source);
    for (const specifier of all) {
      const target = resolveSpecifier(file, specifier);
      assert.ok(!target || rel(target) !== "src/modules/verification/server/v2/endpoint.ts", `${rel(file)} imports the server-only wrapper`);
      assert.notEqual(specifier, "server-only", rel(file));
    }
    const guard = rel(path.resolve(path.dirname(file), all[0] ?? ""));
    assert.equal(guard, "tests/helpers/no-network.mjs", `${rel(file)}: the first import must be the no-network helper`);
  }
});

test("npm run test:unit runs every unit test file, found without a shell glob", () => {
  const found = findUnitTests().map(rel);
  for (const name of ["language/uz-script", "language/text-prep", "language/segment", "sources/registry", "verification/flags", "verification/routing", "verification/integration", "architecture/boundaries"]) {
    assert.ok(found.includes(`tests/unit/${name}.test.mjs`), name);
  }
  // A test file anywhere else under tests/ would never run; tests/e2e belongs to Playwright.
  assert.deepEqual(found, walk(path.join(ROOT, "tests")).map(rel).filter((file) => file.endsWith(".test.mjs")));
  assert.deepEqual(pickUnitTests(["language", "nothing"]), { files: findUnitTests().filter((file) => rel(file).startsWith("tests/unit/language/")), unknown: ["nothing"] });
  assert.ok(found.every((file) => file.endsWith(".test.mjs") && !file.includes("/helpers/")));
  assert.deepEqual(found, [...found].sort());
  const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.scripts["test:unit"], "node scripts/run-unit-tests.mjs");
  assert.match(pkg.scripts.check, /&& npm run test:unit &&/u);
  assert.equal(pkg.scripts["build:registry"], "node --experimental-strip-types scripts/build-registry.mjs");
  assert.equal(pkg.devDependencies["js-yaml"], "4.3.2");
});

// ------------------------------------------------------------------ network guard

test("no-network: fetch, TCP connects and DNS lookups are blocked and recorded without query strings", async () => {
  assert.equal(networkGuardInstalled(), true);
  takeNetworkAttempts();
  await assert.rejects(fetch("https://api.tavily.com/search?api_key=tvly-not-a-real-key"), { code: "ERR_NETWORK_BLOCKED_IN_TESTS" });
  await assert.rejects(fetch(new URL("https://generativelanguage.googleapis.com/v1beta/models/x:generateContent?key=abc")), {
    code: "ERR_NETWORK_BLOCKED_IN_TESTS",
  });
  assert.throws(() => net.connect({ host: "cbu.uz", port: 443 }), { code: "ERR_NETWORK_BLOCKED_IN_TESTS" });
  assert.throws(() => dns.lookup("api.telegram.org", () => {}), { code: "ERR_NETWORK_BLOCKED_IN_TESTS" });
  await assert.rejects(dns.promises.lookup("example.com"), { code: "ERR_NETWORK_BLOCKED_IN_TESTS" });
  const attempts = takeNetworkAttempts();
  assert.deepEqual(attempts, [
    { kind: "fetch", target: "https://api.tavily.com/search" },
    { kind: "fetch", target: "https://generativelanguage.googleapis.com/v1beta/models/x:generateContent" },
    { kind: "connect", target: "cbu.uz:443" },
    { kind: "dns.lookup", target: "api.telegram.org" },
    { kind: "dns.promises.lookup", target: "example.com" },
  ]);
  assert.ok(!JSON.stringify(attempts).includes("key"));
});

test("no-network: every resolve*, reverse and lookupService, both Resolver classes, named imports and UDP are blocked", async () => {
  takeNetworkAttempts();
  const blockedCode = { code: "ERR_NETWORK_BLOCKED_IN_TESTS" };
  for (const name of Object.keys(dns).filter((key) => /^(?:resolve|lookup|reverse$)/u.test(key) && typeof dns[key] === "function")) {
    assert.throws(() => dns[name]("cbu.uz", () => {}), blockedCode, `dns.${name}`);
    await assert.rejects(dns.promises[name]("cbu.uz"), blockedCode, `dns.promises.${name}`);
  }
  for (const name of ["resolve", "resolve4", "resolve6", "resolveAny", "resolveTxt", "resolveSrv", "reverse"]) {
    assert.throws(() => new dns.Resolver()[name]("cbu.uz", () => {}), blockedCode, `dns.Resolver.${name}`);
    await assert.rejects(new dns.promises.Resolver()[name]("cbu.uz"), blockedCode, `dns.promises.Resolver.${name}`);
  }
  // Named imports are bindings of their own; the guard syncs them with the patched module.
  const { resolveTxt, reverse } = await import("node:dns");
  const dnsPromises = await import("node:dns/promises");
  assert.throws(() => resolveTxt("cbu.uz", () => {}), blockedCode);
  assert.throws(() => reverse("8.8.8.8", () => {}), blockedCode);
  await assert.rejects(dnsPromises.resolveCname("cbu.uz"), blockedCode);
  await assert.rejects(dnsPromises.default.resolveMx("cbu.uz"), blockedCode);
  // UDP: no payload is recorded.
  const socket = dgram.createSocket("udp4");
  try {
    assert.throws(() => socket.send(Buffer.from("secret-payload"), 53, "8.8.8.8"), blockedCode);
    assert.throws(() => socket.send(Buffer.from("secret-payload"), 0, 6, 853, "8.8.4.4"), blockedCode);
    assert.throws(() => socket.sendto(Buffer.from("secret-payload"), 0, 6, 5353, "224.0.0.251"), blockedCode);
    assert.throws(() => socket.connect(53, "1.1.1.1"), blockedCode);
  } finally {
    socket.close();
  }
  const attempts = takeNetworkAttempts();
  const kinds = new Set(attempts.map((attempt) => attempt.kind));
  for (const kind of [
    "dns.resolve4",
    "dns.resolveTxt",
    "dns.resolveAny",
    "dns.reverse",
    "dns.lookupService",
    "dns.promises.resolveSoa",
    "dns.promises.reverse",
    "dns.Resolver.resolve6",
    "dns.Resolver.reverse",
    "dns.promises.Resolver.resolveSrv",
  ]) {
    assert.ok(kinds.has(kind), kind);
  }
  assert.deepEqual(attempts.slice(-8), [
    { kind: "dns.resolveTxt", target: "cbu.uz" },
    { kind: "dns.reverse", target: "8.8.8.8" },
    { kind: "dns.promises.resolveCname", target: "cbu.uz" },
    { kind: "dns.promises.resolveMx", target: "cbu.uz" },
    { kind: "dgram.send", target: "8.8.8.8:53" },
    { kind: "dgram.send", target: "8.8.4.4:853" },
    { kind: "dgram.sendto", target: "224.0.0.251:5353" },
    { kind: "dgram.connect", target: "1.1.1.1:53" },
  ]);
  assert.ok(!JSON.stringify(attempts).includes("secret"));
});

test("no-network: a test that swallows the blocked fetch still fails its file under the runner", () => {
  const helper = pathToFileURL(path.join(ROOT, "tests", "helpers", "no-network.mjs")).href;
  const code = [
    `import ${JSON.stringify(helper)};`,
    'import { test } from "node:test";',
    'test("treats the provider as unavailable", async () => {',
    '  try { await fetch("https://api.tavily.com/search?token=secret-value"); } catch { /* check unavailable */ }',
    "});",
    "",
  ].join("\n");
  const directory = mkdtempSync(path.join(tmpdir(), "rufact-verify-guard-"));
  try {
    const file = path.join(directory, "swallow.test.mjs");
    writeFileSync(file, code);
    // NODE_TEST_CONTEXT is set inside `node --test`; without removing it the child would talk the runner protocol.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ["--test", file], { cwd: directory, encoding: "utf8", env });
    const output = `${result.stdout}\n${result.stderr}`;
    assert.equal(result.status, 1, output);
    assert.match(output, /tried to reach the network: fetch https:\/\/api\.tavily\.com\/search/u);
    assert.ok(!output.includes("secret-value"), "the query string must not be printed");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ provider fakes

test("providers: fake fetch records calls, honours aborts and refuses unknown routes", async () => {
  const { fetch: fakeFetch, calls } = routeFetch([
    { match: TAVILY_SEARCH_URL, respond: (call) => jsonResponse(tavilySearchBody({ query: call.json.query })) },
    { match: CBU_RATES_URL, respond: () => jsonResponse(cbuRatesBody()) },
  ]);
  const response = await fakeFetch(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-key" },
    body: JSON.stringify({ query: "dollar kursi" }),
  });
  const body = await response.json();
  assert.equal(body.query, "dollar kursi");
  assert.equal(body.usage.credits, 1);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers["content-type"], "application/json");
  await assert.rejects(fakeFetch("https://evil.example/?u=1"), /No fake route for GET https:\/\/evil\.example\//u);

  const slow = createFakeFetch(() => hangingResponse());
  const controller = new AbortController();
  const pending = slow.fetch("https://api.tavily.com/extract", { signal: controller.signal });
  controller.abort(new DOMException("timeout", "TimeoutError"));
  await assert.rejects(pending, { name: "TimeoutError" });
  await assert.rejects(slow.fetch("https://api.tavily.com/extract", { signal: AbortSignal.abort() }), { name: "AbortError" });
});

test("providers: Tavily, Gemini, CBU and Telegram fixtures follow the documented shapes", async () => {
  for (const status of TAVILY_ERROR_STATUSES) {
    const response = tavilyErrorResponse(status);
    assert.equal(response.status, status);
    assert.equal(typeof (await response.json()).detail.error, "string");
  }
  assert.equal(tavilyErrorResponse(429).headers.get("retry-after"), "30");
  const extract = tavilyExtractBody({ failedResults: [{ url: "https://lex.uz/docs/1", error: "timeout" }], credits: 0 });
  assert.equal(extract.failed_results.length, 1);
  assert.equal(extract.usage.credits, 0);

  const gemini = geminiBody({ claims: [] });
  assert.equal(gemini.candidates[0].finishReason, "STOP");
  assert.deepEqual(JSON.parse(gemini.candidates[0].content.parts[0].text), { claims: [] });
  assert.equal(gemini.usageMetadata.totalTokenCount, 955);
  assert.equal(geminiBlockedBody().promptFeedback.blockReason, "SAFETY");
  assert.equal(geminiTruncatedBody().candidates[0].finishReason, "MAX_TOKENS");

  for (const row of cbuRatesBody()) {
    assert.equal(typeof row.id, "number");
    for (const [key, value] of Object.entries(row)) if (key !== "id") assert.equal(typeof value, "string", key);
    assert.match(row.Date, /^\d{2}\.\d{2}\.\d{4}$/u);
  }
  assert.equal(cbuRatesBody().find((row) => row.Ccy === "IDR").Nominal, "10");

  const update = telegramForwardedPost();
  assert.equal(update.message.forward_origin.type, "channel");
  assert.ok(Math.abs(update.message.forward_origin.chat.id) < 2 ** 52);
});

test("providers: the memory Redis follows the fake clock and records key names", async () => {
  const clock = createFakeClock(Date.UTC(2026, 11, 13));
  const { redis, commands, keys } = createMemoryRedis({ clock });
  assert.equal(await redis.set("rufact:v5:result:abc", "1", { ex: 60, nx: true }), "OK");
  assert.equal(await redis.set("rufact:v5:result:abc", "2", { ex: 60, nx: true }), null);
  assert.equal(await redis.get("rufact:v5:result:abc"), "1");
  assert.equal(await redis.ttl("rufact:v5:result:abc"), 60);
  assert.equal(await redis.incrby("rufact:credits:d:2026-12-13", 5), 5);
  assert.equal(await redis.decrby("rufact:credits:d:2026-12-13", 2), 3);
  const results = await redis.pipeline().incrby("rufact:credits:m:2026-12", 3).expire("rufact:credits:m:2026-12", 3_024_000).exec();
  assert.deepEqual(results, [3, 1]);
  clock.advance(61_000);
  assert.equal(await redis.get("rufact:v5:result:abc"), null);
  assert.deepEqual(keys(), ["rufact:credits:d:2026-12-13", "rufact:credits:m:2026-12"]);
  assert.ok(commands.every(([, key]) => /^rufact:[a-z0-9:-]+$/u.test(key)));
});

// ------------------------------------------------------------------ contract

test("contract: version and closed lists, with no verdict that a failure or the wording model could give", () => {
  assert.equal(CHECK_CONTRACT_VERSION, "rufact-check-v2");
  for (const list of [CLAIM_VERDICTS, CLAIM_STATUSES, HEADLINES]) {
    assert.equal(new Set(list).size, list.length);
    for (const code of list) assert.match(code, /^[A-Z]+(?:_[A-Z]+)*$/u);
  }
  assert.ok(CLAIM_STATUSES.includes("UNAVAILABLE") && CLAIM_STATUSES.includes("NOT_CHECKED"));
  assert.ok(!CLAIM_VERDICTS.some(code => /UNAVAILABLE|NOT_CHECKED|OPINION|ML|STYLE/u.test(code)));
});
