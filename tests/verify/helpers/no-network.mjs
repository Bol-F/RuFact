// Network guard for tests/verify: import it first in every test file.
//
// Replaces globalThis.fetch and blocks TCP connects and DNS lookups. Every attempt is recorded (origin and
// path only: never a query string, a header or a body, so no token can reach the log) and fails the test
// file in a root `after` hook, even when the code under test swallowed the error as "provider unavailable".
// Providers are mocked with tests/verify/helpers/providers.mjs and passed in explicitly.
import dns from "node:dns";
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

  const blockLookup = (name) =>
    function blockedLookup(hostname) {
      throw record(name, String(hostname));
    };
  dns.lookup = blockLookup("dns.lookup");
  dns.resolve = blockLookup("dns.resolve");
  dns.promises.lookup = async (hostname) => {
    throw record("dns.lookup", String(hostname));
  };
  dns.promises.resolve = async (hostname) => {
    throw record("dns.resolve", String(hostname));
  };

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
