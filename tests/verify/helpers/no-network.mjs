// Network guard for tests/verify: import it first in every test file.
//
// Replaces globalThis.fetch and blocks TCP connects (net, so tls, http and http2 too), UDP sends and connects
// (dgram), and every DNS query: each lookup*, resolve* and reverse function of node:dns and node:dns/promises,
// and the same methods of both Resolver classes. Named ESM imports of node:dns see the blocked functions too
// (syncBuiltinESMExports). Every attempt is recorded (origin and path, or host and port only: never a query
// string, a header, a payload or a body, so no token can reach the log) and fails the test file in a root
// `after` hook, even when the code under test swallowed the error as "provider unavailable".
// Providers are mocked with tests/verify/helpers/providers.mjs and passed in explicitly.
import dgram from "node:dgram";
import dns from "node:dns";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import { after } from "node:test";

const STATE = Symbol.for("rufact.verify.no-network");

function describeTarget(input) {
  try {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : String(input?.url));
    return `${url.origin}${url.pathname}`;
  } catch {
    return "unparseable URL";
  }
}

function blocked(kind, target) {
  const error = new Error(`Network access is blocked in tests/verify (${kind} ${target}). Pass a fake instead.`);
  error.code = "ERR_NETWORK_BLOCKED_IN_TESTS";
  return error;
}

function install() {
  const state = { attempts: [] };
  const record = (kind, target) => {
    state.attempts.push({ kind, target });
    return blocked(kind, target);
  };

  globalThis.fetch = async function blockedFetch(input) {
    throw record("fetch", describeTarget(input));
  };

  const originalConnect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function blockedConnect(...args) {
    // net.connect() passes its normalised arguments as one array: [options, callback].
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const options = typeof first === "object" && first !== null ? first : null;
    const pipe = options ? typeof options.path === "string" : typeof first === "string" && Number.isNaN(Number(first));
    if (pipe) return originalConnect.apply(this, args); // local IPC pipes are not network
    const host = options ? (options.host ?? "localhost") : (args[1] ?? "localhost");
    const port = options ? options.port : first;
    throw record("connect", `${host}:${port}`);
  };

  // DNS. dns.promises is the object node:dns/promises exports. Callback functions throw at the call, promise
  // functions reject, like the originals do for invalid arguments.
  const queriesDns = (name) => name.startsWith("lookup") || name.startsWith("resolve") || name === "reverse";
  const blockDns = (kind, asynchronous) =>
    asynchronous
      ? async function blockedDnsQuery(query) {
          throw record(kind, String(query));
        }
      : function blockedDnsQuery(query) {
          throw record(kind, String(query));
        };
  for (const [prefix, api, asynchronous] of [
    ["dns", dns, false],
    ["dns.promises", dns.promises, true],
  ]) {
    for (const name of Object.keys(api)) {
      if (typeof api[name] === "function" && queriesDns(name)) api[name] = blockDns(`${prefix}.${name}`, asynchronous);
    }
    // Own and inherited methods of the Resolver class, shadowed on its prototype: new dns.Resolver().resolve4().
    const prototype = api.Resolver.prototype;
    for (let level = prototype; level && level !== Object.prototype; level = Object.getPrototypeOf(level)) {
      for (const name of Object.getOwnPropertyNames(level)) {
        if (typeof Object.getOwnPropertyDescriptor(level, name)?.value !== "function" || !queriesDns(name)) continue;
        prototype[name] = blockDns(`${prefix}.Resolver.${name}`, asynchronous);
      }
    }
  }

  // UDP: send(msg[, offset, length][, port][, address][, callback]), sendto (old alias), connect(port[, address]).
  const udpTarget = (args) => {
    const port = args.filter((arg) => typeof arg === "number").at(-1);
    const address = args.find((arg) => typeof arg === "string");
    return `${address ?? "localhost"}:${port ?? "connected peer"}`;
  };
  for (const name of ["send", "sendto", "connect"]) {
    dgram.Socket.prototype[name] = function blockedUdp(...args) {
      throw record(`dgram.${name}`, udpTarget(name === "connect" ? args : args.slice(1)));
    };
  }

  // Named ESM imports of builtins (import { resolve4 } from "node:dns") are copies until synced.
  syncBuiltinESMExports();

  const describe = () => state.attempts.map((attempt) => `${attempt.kind} ${attempt.target}`).join(", ");
  after(() => {
    if (state.attempts.length) throw new Error(`Test file tried to reach the network: ${describe()}`);
  });
  // Second line of defence, independent of how a Node version reports a failing root hook: a file that
  // reached for the network never exits with code 0, and says why on stderr.
  process.on("exit", () => {
    if (!state.attempts.length) return;
    process.stderr.write(`Test file tried to reach the network: ${describe()}\n`);
    process.exitCode = 1;
  });
  return state;
}

const state = (globalThis[STATE] ??= install());

/** Returns and clears the recorded attempts (for the guard's own self-test). */
export function takeNetworkAttempts() {
  return state.attempts.splice(0, state.attempts.length);
}

/** True once the guard is active in this process. */
export function networkGuardInstalled() {
  return globalThis[STATE] === state && globalThis.fetch.name === "blockedFetch";
}
