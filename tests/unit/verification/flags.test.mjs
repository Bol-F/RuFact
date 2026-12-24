import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { isProductionEnv, readBooleanFlag, readIntegerFlag, readVerifyFlags, RESULT_TTL_SECONDS } from "#src/modules/verification/domain/flags.ts";
import { fakeEnv } from "../../helpers/providers.mjs";

const DEFAULTS = { apiEnabled: false, production: false, resultTtlSeconds: 3_600 };

test("the v2 API is off unless it is switched on", () => {
  for (const env of [{}, fakeEnv(), { VERIFY_V5_ENABLED: "" }, { VERIFY_V5_ENABLED: "  " }]) assert.deepEqual(readVerifyFlags(env), DEFAULTS);
  assert.ok(Object.isFrozen(readVerifyFlags({})));
});

test("booleans are on only when trim().toLowerCase() === \"true\"", () => {
  for (const value of ["true", " TRUE ", "True"]) assert.equal(readVerifyFlags({ VERIFY_V5_ENABLED: value }).apiEnabled, true, value);
  for (const value of ["1", "yes", "on", "truthy", "false", "tru e"]) assert.equal(readVerifyFlags({ VERIFY_V5_ENABLED: value }).apiEnabled, false, value);
  assert.equal(readBooleanFlag(undefined, true), true);
  assert.equal(readBooleanFlag("  ", true), true);
  assert.equal(readBooleanFlag("false", true), false);
});

test("numbers must be plain integers inside their range, otherwise the default applies", () => {
  const ttl = value => readVerifyFlags({ VERIFY_RESULT_TTL_SECONDS: value }).resultTtlSeconds;
  assert.equal(ttl("60"), 60);
  assert.equal(ttl(" 86400 "), 86_400);
  for (const value of ["59", "86401", "0", "-5", "1e3", "600.5", "0x100", "600s", "", " ", "99999999999", "Infinity"]) assert.equal(ttl(value), 3_600, value);
  assert.equal(readIntegerFlag(undefined, RESULT_TTL_SECONDS, 7), 7);
});

test("production is recognised by either variable, and by nothing else", () => {
  for (const env of [{ RUFACT_ENV: "production" }, { VERCEL_ENV: " Production " }]) {
    assert.equal(isProductionEnv(env), true);
    assert.equal(readVerifyFlags({ ...env, VERIFY_V5_ENABLED: "true" }).production, true);
  }
  for (const env of [{}, { VERCEL_ENV: "preview" }, { NODE_ENV: "production" }, { RUFACT_ENV: "prod" }]) assert.equal(isProductionEnv(env), false);
});
