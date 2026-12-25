import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { createFakeUpstash } from "../../helpers/fake-upstash.mjs";
import { loadRoute } from "../../helpers/load-route.mjs";

const TEXT = "The city council approved a new budget for schools and roads on Monday.";
const RATING = { label: "REAL", confidence: 0.6, meta: { language: "en", modelVersion: "test", explanation: { words: [] } } };

/** Sends one text to the real route on a production server and tells which hosts got it. */
async function hostsAsked(t, address) {
  const settings = {
    NODE_ENV: "production", ML_API_URL: address, ML_API_JWT_SECRET: "test-only-service-secret-with-at-least-32-bytes",
    RATE_LIMIT_HASH_SECRET: "test-only-hash-secret-with-32-bytes!!!!", UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake",
  };
  const before = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
  Object.assign(process.env, settings);
  t.after(() => { for (const [name, value] of Object.entries(before)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  const database = createFakeUpstash(), asked = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (new URL(url).hostname === "redis.example.invalid") return database.fetch(url, init);
    asked.push(new URL(url).host);
    return Response.json(RATING);
  });
  const { POST } = await loadRoute("analyze");
  const response = await POST(new Request("https://site.example/api/analyze", { method: "POST", body: JSON.stringify({ text: TEXT, useGemini: false, locale: "en" }),
    headers: { host: "site.example", origin: "https://site.example", "content-type": "application/json", cookie: "rufact_agreed=2", "x-forwarded-for": "198.51.100.9" } }));
  assert.equal(response.status, 200);
  t.mock.restoreAll();
  return asked;
}

test("a production server sends the text and the service token only over https, or to its own machine", async t => {
  assert.deepEqual(await hostsAsked(t, "https://ml.example/predict"), ["ml.example"]);
  assert.deepEqual(await hostsAsked(t, "http://127.0.0.1:8010/predict"), ["127.0.0.1:8010"]);
  assert.deepEqual(await hostsAsked(t, "http://ml.example/predict"), []);
  assert.deepEqual(await hostsAsked(t, "http://localhost.ml.example/predict"), []);
});
