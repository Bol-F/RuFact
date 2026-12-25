import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { supportAvailabilityFromEnvironment } from "#src/modules/billing/application/support-service.ts";
import { rateLimitAddress, redisCredentials } from "#src/platform/rate-limit.ts";
import { loadFile } from "../../helpers/load-route.mjs";

const DIRECT = { UPSTASH_REDIS_REST_URL: "https://direct.upstash.io", UPSTASH_REDIS_REST_TOKEN: "direct-token" };
const MARKET = { KV_REST_API_URL: "https://market.upstash.io", KV_REST_API_TOKEN: "market-token" };
const market = { url: MARKET.KV_REST_API_URL, token: MARKET.KV_REST_API_TOKEN };

test("empty lines under one pair of database names do not hide the other pair", () => {
  for (const empty of ["", "  "]) assert.deepEqual(redisCredentials({ ...MARKET, UPSTASH_REDIS_REST_URL: empty, UPSTASH_REDIS_REST_TOKEN: empty }), market);
  assert.deepEqual(redisCredentials({ ...MARKET, ...DIRECT }), { url: DIRECT.UPSTASH_REDIS_REST_URL, token: DIRECT.UPSTASH_REDIS_REST_TOKEN });
  assert.equal(redisCredentials({ UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "", KV_REST_API_URL: " ", KV_REST_API_TOKEN: "x" }), null);
});

test("the token of one database is never sent to the address of the other", () => {
  assert.deepEqual(redisCredentials({ ...MARKET, UPSTASH_REDIS_REST_URL: DIRECT.UPSTASH_REDIS_REST_URL }), market);
  assert.deepEqual(redisCredentials({ ...MARKET, UPSTASH_REDIS_REST_TOKEN: "direct-token" }), market);
  assert.equal(redisCredentials({ UPSTASH_REDIS_REST_URL: DIRECT.UPSTASH_REDIS_REST_URL, KV_REST_API_TOKEN: "market-token" }), null);
});

test("voluntary support finds the database under the same names", () => {
  const env = {
    SUPPORT_STARS_ENABLED: "true", TELEGRAM_BOT_TOKEN: ["123456789", "a_made_up_token_for_settings_only"].join(":"), TELEGRAM_WEBHOOK_SECRET: "a".repeat(32),
    RATE_LIMIT_HASH_SECRET: "b".repeat(32), SUPPORT_CONTACT_URL: "https://example.com/help",
  };
  assert.equal(supportAvailabilityFromEnvironment({ ...env, ...MARKET, UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" }).starsEnabled, true);
  assert.equal(supportAvailabilityFromEnvironment({ ...env, UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" }).starsEnabled, false);
});

test("a limit that is not written in digits only means the default", async t => {
  const before = process.env.RATE_LIMIT_MAX_REQUESTS;
  t.after(() => { if (before === undefined) delete process.env.RATE_LIMIT_MAX_REQUESTS; else process.env.RATE_LIMIT_MAX_REQUESTS = before; });
  const limit = async value => {
    process.env.RATE_LIMIT_MAX_REQUESTS = value;
    return (await rateLimitAddress(new Request("https://site.example"), "analyze")).limit;
  };
  assert.equal(await limit("25"), 25);
  assert.equal(await limit(" 25 "), 25);
  for (const value of ["999999abc", "50.5", "1e6", "0x50", "-5", "0", "", " ", "5 0", "9".repeat(20)]) assert.equal(await limit(value), 10, JSON.stringify(value));
});

test("a mistake in the number of paid searches keeps the plans off", async () => {
  const { paidDailyPool } = await loadFile("src/modules/billing/server/plans.ts");
  assert.equal(paidDailyPool({ PAID_DAILY_MAX_REQUESTS: "50" }), 50);
  for (const value of ["50abc", "50.5", "1e3", "-1", "0", "100001", "", undefined]) assert.equal(paidDailyPool({ PAID_DAILY_MAX_REQUESTS: value }), 0, String(value));
});
