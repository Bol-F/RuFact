// The layer rules of src/, as plain functions over file paths. docs/ARCHITECTURE.md explains them.

/** What each layer may import. "shared-ui" is the part of src/shared that needs a browser or React. */
export const MAY_IMPORT = {
  domain: ["domain", "shared"],
  copy: ["domain", "copy", "shared"],
  application: ["domain", "copy", "application", "shared"],
  infrastructure: ["domain", "copy", "application", "infrastructure", "platform", "shared"],
  server: ["domain", "copy", "application", "infrastructure", "server", "platform", "shared"],
  client: ["domain", "copy", "client", "shared", "shared-ui"],
  ui: ["domain", "copy", "client", "ui", "shared", "shared-ui"],
  platform: ["platform", "shared"],
  shared: ["shared"],
  "shared-ui": ["shared", "shared-ui"],
};
export const MODULE_LAYERS = ["domain", "copy", "application", "infrastructure", "server", "client", "ui"];
/** Layers that only the server may load. */
export const SERVER_LAYERS = ["application", "infrastructure", "server", "platform"];

/** Module and layer of a file in src/, or null for a file outside it and for the routes in src/app. */
export function placeOf(file) {
  const parts = file.split("/");
  if (parts[0] !== "src") return null;
  if (parts[1] === "modules") return { module: parts[2], layer: parts[3] };
  if (parts[1] === "platform") return { module: "platform", layer: "platform" };
  if (parts[1] === "shared") return { module: "shared", layer: parts[2] === "ui" || parts[2] === "client" ? "shared-ui" : "shared" };
  return null;
}

/** The imports that break a layer rule, as sorted "from -> to" lines. */
export function layerViolations(edges) {
  const found = new Set();
  for (const { from, to } of edges) {
    const a = placeOf(from), b = placeOf(to);
    if (!b) { if (a && to.startsWith("src/app/")) found.add(`${from} -> ${to}`); continue; }
    if (!a) { if (from.startsWith("src/app/") && b.layer === "infrastructure") found.add(`${from} -> ${to}`); continue; }
    const foreignAdapter = b.layer === "infrastructure" && a.module !== b.module;
    if (foreignAdapter || !(MAY_IMPORT[a.layer] ?? []).includes(b.layer)) found.add(`${from} -> ${to}`);
  }
  return [...found].sort();
}

/** Groups of "module/layer" pairs that import each other in a circle; each group and the list are sorted. */
export function layerCycles(edges) {
  const graph = new Map();
  for (const { from, to } of edges) {
    const a = placeOf(from), b = placeOf(to);
    if (!a || !b) continue;
    const [x, y] = [`${a.module}/${a.layer}`, `${b.module}/${b.layer}`];
    if (x === y) continue;
    if (!graph.has(x)) graph.set(x, new Set());
    graph.get(x).add(y);
  }
  const reach = (start) => {
    const seen = new Set(), queue = [...(graph.get(start) ?? [])];
    while (queue.length) { const next = queue.pop(); if (!seen.has(next)) { seen.add(next); queue.push(...(graph.get(next) ?? [])); } }
    return seen;
  };
  const reached = new Map([...graph.keys()].map((node) => [node, reach(node)]));
  const groups = new Set();
  for (const node of graph.keys()) {
    if (!reached.get(node).has(node)) continue;
    groups.add([...reached.get(node)].filter((other) => reached.get(other)?.has(node)).sort().join(" <-> "));
  }
  return [...groups].sort();
}
