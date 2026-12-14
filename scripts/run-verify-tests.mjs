// Runs every tests/verify/**/*.test.mjs with the Node test runner.
//
// The file list is built here with readdirSync, not with a shell glob: npm runs scripts through cmd.exe on
// Windows and sh on Linux, and neither expands ** the same way (CI runs Node 22 on Ubuntu). Helpers live in
// tests/verify/helpers and are not test files.
import { spawnSync } from "node:child_process";
import { readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_DIR = path.join(ROOT, "tests", "verify");

export function findVerifyTests(directory = TEST_DIR) {
  const found = [];
  const walk = (current) => {
    const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".test.mjs")) found.push(full);
    }
  };
  walk(directory);
  return found;
}

function main() {
  const files = findVerifyTests();
  if (!files.length) {
    console.error("No tests found in tests/verify.");
    process.exitCode = 1;
    return;
  }
  const relative = files.map((file) => path.relative(ROOT, file).split(path.sep).join("/"));
  console.log(`Running ${relative.length} verify test files:\n  ${relative.join("\n  ")}`);
  // The suite measures wall-clock NLP bounds. Keep worker contention bounded on shared CI machines.
  const result = spawnSync(process.execPath, ["--test", "--test-concurrency=4", "--experimental-strip-types", ...relative], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
