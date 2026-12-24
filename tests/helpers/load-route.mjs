// Loads a route of src/app as it is, together with everything it imports. Next.js finds these names by itself, Node does not.
import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    // Next.js starts this work after the answer. Here it starts at once, and a test can wait for `globalThis.afterAnswers`.
    if (specifier.endsWith("/after-response.ts")) return { url: "data:text/javascript,export const afterResponse = (_, work) => { (globalThis.afterAnswers ??= []).push(work()); };", shortCircuit: true };
    const name = specifier === "next/server" ? "next/server.js"
      : specifier.startsWith("@/") ? `${root}${specifier.slice(2)}.ts` : specifier;
    const found = next(name, context);
    // The project's own files are loaded once for each server, so that each has its own memory.
    const server = /\?server=\w+$/u.exec(context.parentURL ?? "")?.[0];
    const own = found.url.startsWith(root) && !found.url.includes("/node_modules/") && !found.url.includes("?");
    return server && own ? { ...found, url: found.url + server } : found;
  },
});

/** The same name of a server gives the same memory, like one running server that answers several requests. */
export const loadFile = (path, server = "first") => import(`${root}${path}?server=${server}`);
export const loadRoute = (address, server) => loadFile(`src/app/api/${address}/route.ts`, server);
