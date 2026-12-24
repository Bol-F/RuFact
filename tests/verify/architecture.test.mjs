import "./helpers/no-network.mjs";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { layerCycles, layerViolations, MODULE_LAYERS, placeOf } from "./helpers/architecture.mjs";
import { importEdges, rel, ROOT, specifiers, walk, withoutComments } from "./helpers/source-tree.mjs";

// The move into src/ runs one module at a time. These lists name what is not in its final shape yet.
// They only ever get shorter: a line that no longer applies fails the test as well, so it has to be deleted.
const FOLDERS_STILL_OUTSIDE = [];
const KNOWN_VIOLATIONS = [
  "src/app/api/analyze/route.ts -> src/modules/verification/infrastructure/ml-service-auth.ts",
  "src/modules/chat/server/ai-chat.ts -> src/modules/verification/infrastructure/gemini-judge.ts",
  "src/modules/telegram/application/format.ts -> src/modules/verification/infrastructure/gemini-judge.ts",
  "src/modules/telegram/application/handle-message.ts -> src/modules/verification/infrastructure/gemini-judge.ts",
  "src/modules/verification/application/check-engine.ts -> src/modules/verification/infrastructure/gemini-judge.ts",
  "src/modules/verification/application/check-engine.ts -> src/modules/verification/infrastructure/second-judge.ts",
  "src/modules/verification/application/check-engine.ts -> src/modules/verification/infrastructure/second-search.ts",
  "src/modules/verification/application/check-engine.ts -> src/modules/verification/infrastructure/tavily-search.ts",
  "src/modules/verification/application/check-engine.ts -> src/modules/verification/infrastructure/telemetry.ts",
  "src/modules/verification/application/claim-validator.ts -> src/modules/verification/infrastructure/tavily-search.ts",
  "src/modules/verification/application/evidence/rate-answer.ts -> src/modules/verification/infrastructure/gemini-judge.ts",
  "src/modules/verification/application/evidence/rate-answer.ts -> src/modules/verification/infrastructure/official-figures.ts",
  "src/modules/verification/application/resolve-analysis.ts -> src/modules/verification/client/analyze-text.ts",
  "src/modules/verification/application/resolve-analysis.ts -> src/modules/verification/infrastructure/gemini-judge.ts",
  "src/modules/verification/copy/result-state-copy.ts -> src/modules/verification/client/analyze-text.ts",
  "src/modules/verification/domain/contract.ts -> src/modules/verification/client/analyze-text.ts",
  "src/platform/rate-limit.ts -> src/modules/verification/application/credit-ledger.ts"
];
const KNOWN_CYCLES = [
  "platform/platform <-> verification/application <-> verification/infrastructure",
  "verification/client <-> verification/domain"
];
const KNOWN_IMPURE = [];

const SRC = path.join(ROOT, "src");
const MODULES = path.join(SRC, "modules");
const files = existsSync(SRC) ? walk(SRC) : [];
const edges = importEdges(files);

test("the layer checker reports each kind of broken rule", () => {
  const edge = (from, to) => ({ from: `src/${from}`, to: `src/${to}` });
  const broken = [
    edge("modules/a/domain/x.ts", "modules/a/application/y.ts"),
    edge("modules/a/domain/x.ts", "shared/ui/Button.tsx"),
    edge("modules/a/application/x.ts", "modules/a/infrastructure/y.ts"),
    edge("modules/a/application/x.ts", "platform/redis.ts"),
    edge("modules/a/server/x.ts", "modules/b/infrastructure/y.ts"),
    edge("modules/a/ui/X.tsx", "modules/a/server/y.ts"),
    edge("modules/a/client/x.ts", "modules/a/ui/Y.tsx"),
    edge("modules/a/made-up/x.ts", "shared/i18n/locale.ts"),
    edge("modules/a/ui/X.tsx", "app/page.tsx"),
    edge("platform/x.ts", "modules/a/domain/y.ts"),
    edge("shared/x.ts", "modules/a/domain/y.ts"),
    edge("app/page.tsx", "modules/a/infrastructure/y.ts"),
  ];
  assert.equal(layerViolations(broken).length, broken.length);
  assert.deepEqual(layerViolations([
    edge("modules/a/domain/x.ts", "modules/b/domain/y.ts"),
    edge("modules/a/infrastructure/x.ts", "modules/a/application/y.ts"),
    edge("modules/a/server/x.ts", "modules/b/server/y.ts"),
    edge("modules/a/ui/X.tsx", "modules/b/ui/Y.tsx"),
    edge("app/api/x/route.ts", "modules/a/server/y.ts"),
  ]), []);
  assert.deepEqual(layerCycles([
    edge("modules/a/server/x.ts", "modules/b/server/y.ts"),
    edge("modules/b/server/z.ts", "modules/a/server/w.ts"),
    edge("modules/b/server/z.ts", "modules/b/domain/w.ts"),
  ]), ["a/server <-> b/server"]);
});

test("the folders outside src/ are exactly the ones still waiting to move", () => {
  const present = ["app", "components", "hooks", "lib"].filter((name) => existsSync(path.join(ROOT, name)));
  assert.deepEqual(present, FOLDERS_STILL_OUTSIDE);
  for (const name of present) assert.ok(walk(path.join(ROOT, name)).length, `${name} holds no source file: delete it`);
});

test("src/ keeps the layer rules", () => {
  assert.deepEqual(layerViolations(edges), [...KNOWN_VIOLATIONS].sort());
});

test("no two module layers import each other in a circle", () => {
  assert.deepEqual(layerCycles(edges), [...KNOWN_CYCLES].sort());
});

test("rules, texts and use cases read no environment, no framework and no server-only marker", () => {
  const impure = new Set();
  for (const file of files) {
    const layer = placeOf(rel(file))?.layer;
    if (!["domain", "copy", "application", "shared"].includes(layer)) continue;
    const source = readFileSync(file, "utf8");
    if (/\bprocess\s*\.\s*env\b/u.test(withoutComments(source))) impure.add(`${rel(file)}: process.env`);
    for (const specifier of specifiers(source)) {
      const node = specifier.startsWith("node:") && layer !== "application";
      if (node || specifier === "server-only" || specifier === "next" || specifier.startsWith("next/")) impure.add(`${rel(file)}: ${specifier}`);
    }
  }
  assert.deepEqual([...impure].sort(), [...KNOWN_IMPURE].sort());
});

test("modules hold only known layers, no re-export files, and no folder name that Vercel would leave out", () => {
  // .vercelignore patterns without a leading slash match at any depth: src/modules/x/docs/ would vanish on Vercel only.
  const ignored = readFileSync(path.join(ROOT, ".vercelignore"), "utf8").split(/\r?\n/u).map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#")).map((line) => line.replace(/\/$/u, "")).filter((line) => !line.includes("/"));
  assert.ok(ignored.includes("docs") && ignored.includes("tests"));
  for (const file of files) for (const part of rel(file).split("/")) assert.ok(!ignored.includes(part), `${rel(file)} is left out by .vercelignore`);
  if (!existsSync(MODULES)) return;
  for (const name of readdirSync(MODULES)) {
    for (const layer of readdirSync(path.join(MODULES, name))) {
      assert.ok(MODULE_LAYERS.includes(layer), `src/modules/${name}/${layer} is not a known layer`);
      assert.ok(!existsSync(path.join(MODULES, name, layer, "index.ts")), `src/modules/${name}/${layer}/index.ts: import the file itself`);
    }
  }
});

test("npm run test:unit runs every unit test file", () => {
  const { scripts } = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const listed = new Set();
  const read = (name, seen = new Set()) => {
    if (seen.has(name)) return;
    seen.add(name);
    assert.ok(scripts[name], `package.json has no script ${name}`);
    for (const match of scripts[name].matchAll(/npm run (\S+)|(\S+\.test\.mjs)/gu)) {
      if (match[1]) read(match[1], seen);
      else listed.add(match[2]);
    }
  };
  read("test:unit");
  // tests/verify has its own runner, which finds its files itself; tests/e2e belongs to Playwright.
  const present = walk(path.join(ROOT, "tests")).map(rel).filter((file) => file.endsWith(".test.mjs") && !file.startsWith("tests/verify/"));
  assert.ok(present.length >= 45, `only ${present.length} unit test files found`);
  assert.deepEqual([...listed].sort(), present);
});
