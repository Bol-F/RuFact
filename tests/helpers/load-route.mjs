// Loads a route of src/app as it is, together with everything it imports. Next.js finds these names by itself, Node does not.
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    // Next.js starts this work after the answer. Here it starts at once, and a test can wait for `globalThis.afterAnswers`.
    if (specifier.endsWith("/after-response.ts")) return { url: "data:text/javascript,export const afterResponse = (_, work) => { (globalThis.afterAnswers ??= []).push(work()); };", shortCircuit: true };
    // The same for the two files that ask Next.js itself for it.
    if (specifier === "next/server" && /\/(?:after-response|v2\/endpoint)\.ts(?:\?|$)/u.test(context.parentURL ?? "")) return { url: "data:text/javascript,export const after = work => { (globalThis.afterAnswers ??= []).push(work()); };", shortCircuit: true };
    const name = specifier === "next/server" || specifier === "next/constants" ? `${specifier}.js` : specifier;
    const resolved = next(name, context);
    // The project's own files are loaded once for each server, so that each has its own memory.
    const server = /\?server=[^?]+$/u.exec(context.parentURL ?? "")?.[0];
    const own = resolved.url.startsWith(root) && !resolved.url.includes("/node_modules/") && !resolved.url.includes("?");
    if (!own) return resolved;
    // The site's build reads the data files without being told that they are JSON.
    if (resolved.url.endsWith(".json")) return { ...resolved, importAttributes: { type: "json" } };
    return server ? { ...resolved, url: resolved.url + server } : resolved;
  },
});

/** The same name of a server gives the same memory, like one running server that answers several requests. */
export const loadFile = (path, server = "first") => import(`${root}${path}?server=${server}`);
export const loadRoute = (address, server) => loadFile(`src/app/api/${address}/route.ts`, server);

/** Waits for the work that starts after an answer, and for what that work starts. It still needs the test's made-up services. */
export async function afterAnswers() {
  const started = globalThis.afterAnswers ??= [];
  for (let seen = -1; seen !== started.length;) {
    seen = started.length;
    await Promise.all(started);
    await new Promise(resolve => { setImmediate(resolve); });
  }
}
