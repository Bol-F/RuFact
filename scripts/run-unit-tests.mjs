// Runs the unit tests with the Node test runner: all of tests/unit, or only the folders and files named after it.
//
//   npm run test:unit
//   npm run test:unit -- verification telegram/telegram-webhook
//
// The file list is built here, not with a shell glob: npm runs scripts through cmd.exe on Windows and sh on Linux,
// and neither expands ** the same way.
import { spawnSync } from "node:child_process";
import { readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TEST_DIR = path.join(ROOT, "tests", "unit");

export function findUnitTests(directory = TEST_DIR) {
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

const nameOf = (file) => path.relative(TEST_DIR, file).split(path.sep).join("/").replace(/\.test\.mjs$/u, "");

/** The files a list of names asks for, and the names that match nothing. */
export function pickUnitTests(names, files = findUnitTests()) {
  const picks = (file, name) => nameOf(file) === name || nameOf(file).startsWith(`${name}/`);
  return {
    files: names.length ? files.filter((file) => names.some((name) => picks(file, name))) : files,
    unknown: names.filter((name) => !files.some((file) => picks(file, name))),
  };
}

function main() {
  const { files, unknown } = pickUnitTests(process.argv.slice(2));
  if (unknown.length || !files.length) {
    console.error(unknown.length ? `No unit tests match: ${unknown.join(", ")}` : "No tests found in tests/unit.");
    process.exitCode = 1;
    return;
  }
  console.log(`Running ${files.length} unit test files.`);
  // Some tests measure wall-clock time, so the number of files that run side by side stays bounded.
  const result = spawnSync(process.execPath, ["--test", "--test-concurrency=4", "--experimental-strip-types", ...files.map((file) => path.relative(ROOT, file))], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
