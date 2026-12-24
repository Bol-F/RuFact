import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { identityKeyPrefix, keyNamespace, sharedRedis } from "#src/platform/redis.ts";
import { telegramBotId } from "#src/shared/telegram-identity.ts";

// Stored data is found by these names. The expected values are written out, not computed, on purpose:
// a change here means that plans, histories, receipts and bot settings already saved are no longer found.
const TOKEN = ["123456789", "a_made_up_token_for_key_names_only"].join(":");

test("the namespace is cleaned, cut to 48 characters and falls back to rufact", () => {
  assert.equal(keyNamespace({}), "rufact");
  assert.equal(keyNamespace({ RATE_LIMIT_NAMESPACE: "   " }), "rufact");
  assert.equal(keyNamespace({ RATE_LIMIT_NAMESPACE: " prod:eu/1 " }), "prod-eu-1");
  assert.equal(keyNamespace({ RATE_LIMIT_NAMESPACE: "x".repeat(60) }), "x".repeat(48));
});

test("plans and payments follow the bot's number, the bot's own data follows its token", () => {
  const env = { RATE_LIMIT_NAMESPACE: "site" };
  assert.equal(telegramBotId(TOKEN), "123456789");
  assert.equal(identityKeyPrefix("plans", telegramBotId(TOKEN), env), "site:plans:15e2b0d3c33891eb:");
  assert.equal(identityKeyPrefix("plans", "no-bot", env), "site:plans:211d0b03029307cf:");
  assert.equal(identityKeyPrefix("support", telegramBotId(TOKEN), env), "site:support:15e2b0d3c33891eb:");
  assert.equal(identityKeyPrefix("telegram", TOKEN, env), "site:telegram:2a00643c696ab34f:");
});

test("no database address means no connection", () => {
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) delete process.env[name];
  assert.equal(sharedRedis(), null);
});
