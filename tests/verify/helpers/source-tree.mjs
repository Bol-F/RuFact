// Reads the source tree for the structure tests: which files exist, what each one imports, and which layer it is in.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
export const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs"];

export const rel = (file) => path.relative(ROOT, file).split(path.sep).join("/");

/** Every source file below a folder. A folder that does not exist is an error: a check over it would pass on nothing. */
export function walk(directory) {
  if (!existsSync(directory)) throw new Error(`${rel(directory)} does not exist: update the folder this check looks at`);
  const out = [];
  const visit = (current) => {
    for (const name of readdirSync(current).sort()) {
      if (name === "node_modules" || name.startsWith(".")) continue;
      const full = path.join(current, name);
      if (statSync(full).isDirectory()) visit(full);
      else if (SOURCE_EXTENSIONS.includes(path.extname(name))) out.push(full);
    }
  };
  visit(directory);
  return out;
}

export function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/(^|[^:\\"'`])\/\/[^\n]*/gu, "$1");
}

/** Every module specifier a file loads: static imports and re-exports, dynamic import() and require(). */
export function specifiers(source) {
  const code = withoutComments(source);
  const found = [];
  const patterns = [
    /(?:^|[\s;])(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/gu,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/gu,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/gu,
  ];
  for (const pattern of patterns) for (const m of code.matchAll(pattern)) found.push(m[1]);
  return found;
}

export function resolveSpecifier(fromFile, specifier) {
  let base;
  if (specifier.startsWith("#src/")) base = path.join(ROOT, "src", specifier.slice(5));
  else if (specifier.startsWith("@/")) base = path.join(ROOT, specifier.slice(2));
  else if (specifier.startsWith(".")) base = path.resolve(path.dirname(fromFile), specifier);
  else return null; // a package or a built-in
  const candidates = [base, ...SOURCE_EXTENSIONS.map((ext) => base + ext), ...SOURCE_EXTENSIONS.map((ext) => path.join(base, `index${ext}`))];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null;
}

/** The imports between files of one tree, as `{ from, to }` with paths relative to the repository. */
export function importEdges(files) {
  const edges = [];
  for (const file of files) {
    for (const specifier of specifiers(readFileSync(file, "utf8"))) {
      const target = resolveSpecifier(file, specifier);
      if (target) edges.push({ from: rel(file), to: rel(target) });
    }
  }
  return edges;
}
