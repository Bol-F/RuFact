import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { handleSupportStarsRequest } from "#src/modules/billing/server/support-http.ts";
import { readVerifyFlags } from "#src/modules/verification/domain/flags.ts";
import { handleCheck } from "#src/modules/verification/server/v2/http.ts";
import { loadRoute } from "../../helpers/load-route.mjs";

// Behind a proxy a server knows its public name only from the headers: the address in `request.url` is its own.
const INSIDE = "http://localhost:3000", SITE = "https://rufact.example", HOST = { host: "rufact.example" };
const post = (path, headers) => new Request(`${INSIDE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" });

const route = name => async headers => (await (await loadRoute(name)).POST(post(`/api/${name}`, headers))).status;
/** What each guard answers to a request, and what it answers when the origin was accepted: the next check refuses it then. */
const GUARDS = {
  analyze: { ask: route("analyze"), accepted: 428, script: true, sameSite: true },
  extract: { ask: route("extract"), accepted: 428, script: true, sameSite: true },
  chat: { ask: route("chat"), accepted: 428, script: true, sameSite: true },
  "support/stars": {
    ask: async headers => (await handleSupportStarsRequest(post("/api/support/stars", headers), { enabled: () => false })).status, accepted: 503,
  },
  "v2/check": {
    ask: async headers => (await handleCheck(post("/api/v2/check", headers), {
      flags: readVerifyFlags({ VERIFY_V5_ENABLED: "true" }), identity: "synthetic", secret: "x".repeat(32), namespace: "fixture",
      limit: async () => ({ allowed: false, configured: false }),
    })).status, accepted: 503, script: true,
  },
};

for (const [name, { ask, accepted, script = false, sameSite = false }] of Object.entries(GUARDS)) {
  test(`${name}: the origin is compared with the name under which the visitor opened the site`, async () => {
    assert.equal(await ask({ ...HOST, origin: SITE, "sec-fetch-site": "same-origin" }), accepted, "the site itself");
    assert.equal(await ask({ host: "10.0.0.7:3000", "x-forwarded-host": "rufact.example", origin: SITE }), accepted, "the site behind a proxy");
    for (const origin of [INSIDE, "https://evil.example", "https://rufact.example.evil.example", "https://rufact.example:8443", "null", "rufact.example"]) {
      assert.equal(await ask({ ...HOST, origin }), 403, origin);
    }
    assert.equal(await ask({ host: "evil.example", "x-forwarded-host": "rufact.example", origin: "https://evil.example" }), 403, "the proxy's word counts");
    assert.equal(await ask({ origin: SITE }), 403, "without a host nothing can be compared");
    assert.equal(await ask({ ...HOST, origin: SITE, "x-forwarded-proto": "https" }), accepted, "an encrypted page of the encrypted site");
    assert.equal(await ask({ ...HOST, origin: "http://rufact.example", "x-forwarded-proto": "https" }), 403, "an unencrypted page of the encrypted site");
    assert.equal(await ask({ ...HOST, origin: "http://rufact.example", "x-forwarded-proto": "https, http" }), 403, "the same behind two proxies");
  });

  test(`${name}: what the browser says about the sender counts too`, async () => {
    assert.equal(await ask({ ...HOST, origin: SITE, "sec-fetch-site": "cross-site" }), 403);
    assert.equal(await ask({ ...HOST, origin: SITE, "sec-fetch-site": "none" }), 403);
    assert.equal(await ask({ ...HOST, origin: SITE, "sec-fetch-site": "same-site" }), sameSite ? accepted : 403);
    assert.equal(await ask(HOST), script ? accepted : 403, "a script that names no origin");
    assert.equal(await ask({ ...HOST, origin: "" }), script ? accepted : 403, "an empty origin names none either");
  });
}
