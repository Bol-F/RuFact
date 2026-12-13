import "./helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  budgetFor,
  dailyMaxCredits,
  FLAG_RANGES,
  isProductionEnv,
  limiterDailyRequests,
  PROFILE_BUDGETS,
  readBooleanFlag,
  readEnumFlag,
  readIntegerFlag,
  readVerifyFlags,
} from "../../lib/verify/flags.ts";
import { fakeEnv } from "./helpers/providers.mjs";

const DEFAULTS = {
  v5Enabled: false,
  profile: "lite",
  maxClaims: null,
  maxCreditsPerCheck: null,
  internetDailyMaxCredits: 30,
  internetMonthlyMaxCredits: null,
  extractEnabled: true,
  scriptVariantQuery: false,
  exactOriginQuery: false,
  crossLanguageQuery: false,
  lexExtractEnabled: false,
  snippetDecisive: false,
  unknownDomainsAsSecondary: false,
  registryAllowUnreviewed: false,
  uzVetoesMode: "shadow",
  languageVetoMode: "shadow",
  resultTtlSeconds: 3_600,
  resultCacheMode: "off",
  resultRateLimitMax: 30,
  resultRateLimitWindowSeconds: 60,
  v5Analyze: false,
  statisticalSignalEnabled: false,
  statisticalSignalPublic: false,
  telegramForwardOriginEnabled: false,
  telegramVerifyV5: false,
  production: false,
};

test("defaults: v5 off, cost flags off, statistical signal hidden (D1), today's daily ceiling", () => {
  const flags = readVerifyFlags(fakeEnv());
  assert.deepEqual({ ...flags }, DEFAULTS);
  assert.ok(Object.isFrozen(flags));
  assert.deepEqual(budgetFor(flags), { maxClaims: 3, maxCreditsPerCheck: 5 });
  assert.deepEqual(budgetFor(flags, "full"), { maxClaims: 4, maxCreditsPerCheck: 6 });
  assert.deepEqual(PROFILE_BUDGETS, { lite: { maxClaims: 3, maxCreditsPerCheck: 5 }, full: { maxClaims: 4, maxCreditsPerCheck: 6 } });
});

test("booleans are on only when trim().toLowerCase() === \"true\"", () => {
  for (const value of ["true", "TRUE", " True ", "true\n", "\ttrue"]) assert.equal(readBooleanFlag(value), true, JSON.stringify(value));
  for (const value of [undefined, "", " ", "1", "yes", "on", "y", "enabled", "truthy", "true1", "t rue", "false", "FALSE"]) {
    assert.equal(readBooleanFlag(value), false, JSON.stringify(value));
  }
  // The one default-on flag: unset or blank keeps it on, any other value but "true" turns it off.
  assert.equal(readVerifyFlags(fakeEnv()).extractEnabled, true);
  assert.equal(readVerifyFlags(fakeEnv({ VERIFY_EXTRACT_ENABLED: "  " })).extractEnabled, true);
  assert.equal(readVerifyFlags(fakeEnv({ VERIFY_EXTRACT_ENABLED: "false" })).extractEnabled, false);
  assert.equal(readVerifyFlags(fakeEnv({ VERIFY_EXTRACT_ENABLED: "0" })).extractEnabled, false);
  assert.equal(readVerifyFlags(fakeEnv({ VERIFY_EXTRACT_ENABLED: "TRUE" })).extractEnabled, true);
  assert.equal(readVerifyFlags(fakeEnv({ VERIFY_V5_ENABLED: "1" })).v5Enabled, false);
  assert.equal(readVerifyFlags(fakeEnv({ VERIFY_V5_ENABLED: " true " })).v5Enabled, true);
});

test("numbers must be plain integers inside their ranges, otherwise the default applies", () => {
  const range = { min: 1, max: 6 };
  assert.equal(readIntegerFlag("4", range, null), 4);
  assert.equal(readIntegerFlag(" 6 ", range, null), 6);
  assert.equal(readIntegerFlag("05", range, null), 5);
  for (const value of [undefined, "", "0", "7", "-1", "3.5", "1e1", "0x3", "4 claims", "Infinity", "NaN", "9999999999"]) {
    assert.equal(readIntegerFlag(value, range, null), null, JSON.stringify(value));
    assert.equal(readIntegerFlag(value, range, 3), 3, JSON.stringify(value));
  }
  const at = (name, value) => readVerifyFlags(fakeEnv({ [name]: value }));
  assert.equal(at("VERIFY_MAX_CLAIMS", "6").maxClaims, 6);
  assert.equal(at("VERIFY_MAX_CLAIMS", "7").maxClaims, null);
  assert.equal(at("VERIFY_MAX_CREDITS_PER_CHECK", "1").maxCreditsPerCheck, null);
  assert.equal(at("VERIFY_MAX_CREDITS_PER_CHECK", "12").maxCreditsPerCheck, 12);
  assert.equal(at("VERIFY_MAX_CREDITS_PER_CHECK", "13").maxCreditsPerCheck, null);
  assert.equal(at("VERIFY_RESULT_TTL_SECONDS", "59").resultTtlSeconds, 3_600);
  assert.equal(at("VERIFY_RESULT_TTL_SECONDS", "86400").resultTtlSeconds, 86_400);
  assert.equal(at("VERIFY_RESULT_TTL_SECONDS", "86401").resultTtlSeconds, 3_600);
  assert.equal(at("VERIFY_RESULT_RATE_LIMIT_MAX", "600").resultRateLimitMax, 600);
  assert.equal(at("VERIFY_RESULT_RATE_LIMIT_MAX", "601").resultRateLimitMax, 30);
  assert.equal(at("VERIFY_RESULT_RATE_LIMIT_WINDOW", "9").resultRateLimitWindowSeconds, 60);
  assert.equal(at("VERIFY_RESULT_RATE_LIMIT_WINDOW", "3600").resultRateLimitWindowSeconds, 3_600);
  assert.deepEqual(FLAG_RANGES.VERIFY_MAX_CLAIMS, { min: 1, max: 6 });
  const custom = readVerifyFlags(fakeEnv({ VERIFY_PROFILE: "full", VERIFY_MAX_CLAIMS: "2", VERIFY_MAX_CREDITS_PER_CHECK: "9" }));
  assert.deepEqual(budgetFor(custom), { maxClaims: 2, maxCreditsPerCheck: 9 });
  assert.deepEqual(budgetFor(custom, "lite"), { maxClaims: 2, maxCreditsPerCheck: 9 });
});

test("INTERNET_DAILY_MAX_CREDITS defaults to the limiter's INTERNET_DAILY_MAX_REQUESTS or 30", () => {
  assert.equal(dailyMaxCredits(fakeEnv()), 30);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_REQUESTS: "50" })), 50);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_REQUESTS: "abc" })), 30);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_REQUESTS: "0" })), 30);
  // Parse requests like the existing limiter, then clamp the separate credit budget.
  assert.equal(limiterDailyRequests(fakeEnv({ INTERNET_DAILY_MAX_REQUESTS: "25 per day" })), 25);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_REQUESTS: "1500" })), 1_000);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_REQUESTS: "5000", INTERNET_DAILY_MAX_CREDITS: "5000" })), 1_000);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_CREDITS: "31", INTERNET_DAILY_MAX_REQUESTS: "50" })), 31);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_CREDITS: "0", INTERNET_DAILY_MAX_REQUESTS: "50" })), 50);
  assert.equal(dailyMaxCredits(fakeEnv({ INTERNET_DAILY_MAX_CREDITS: "1001" })), 30);
});

test("INTERNET_MONTHLY_MAX_CREDITS unset means off", () => {
  assert.equal(readVerifyFlags(fakeEnv()).internetMonthlyMaxCredits, null);
  assert.equal(readVerifyFlags(fakeEnv({ INTERNET_MONTHLY_MAX_CREDITS: "" })).internetMonthlyMaxCredits, null);
  assert.equal(readVerifyFlags(fakeEnv({ INTERNET_MONTHLY_MAX_CREDITS: "900" })).internetMonthlyMaxCredits, 900);
  assert.equal(readVerifyFlags(fakeEnv({ INTERNET_MONTHLY_MAX_CREDITS: "0" })).internetMonthlyMaxCredits, null);
  assert.equal(readVerifyFlags(fakeEnv({ INTERNET_MONTHLY_MAX_CREDITS: "100001" })).internetMonthlyMaxCredits, null);
});

test("VERIFY_REGISTRY_ALLOW_UNREVIEWED is ignored in production", () => {
  const allow = { VERIFY_REGISTRY_ALLOW_UNREVIEWED: "true" };
  assert.equal(readVerifyFlags(fakeEnv(allow)).registryAllowUnreviewed, true);
  assert.equal(readVerifyFlags(fakeEnv({ ...allow, VERCEL_ENV: "preview" })).registryAllowUnreviewed, true);
  for (const production of [{ RUFACT_ENV: "production" }, { VERCEL_ENV: "production" }, { VERCEL_ENV: " Production " }, { RUFACT_ENV: "PRODUCTION", VERCEL_ENV: "preview" }]) {
    const flags = readVerifyFlags(fakeEnv({ ...allow, ...production }));
    assert.equal(flags.registryAllowUnreviewed, false, JSON.stringify(production));
    assert.equal(flags.production, true);
    assert.equal(isProductionEnv(fakeEnv(production)), true);
  }
  assert.equal(isProductionEnv(fakeEnv({ NODE_ENV: "production" })), false); // next build sets NODE_ENV everywhere
});

test("enum flags fall back to their defaults", () => {
  const mode = (value) => readVerifyFlags(fakeEnv({ VERIFY_UZ_VETOES_MODE: value })).uzVetoesMode;
  assert.equal(mode("shadow"), "shadow");
  assert.equal(mode("enforce-base"), "enforce-base");
  assert.equal(mode(" ENFORCE "), "enforce");
  for (const value of ["", "enforce_base", "on", "true", "strict"]) assert.equal(mode(value), "shadow", value);
  const veto = (value) => readVerifyFlags(fakeEnv({ VERIFY_LANGUAGE_VETO_MODE: value })).languageVetoMode;
  assert.equal(veto("enforce"), "enforce");
  assert.equal(veto("enforce-base"), "shadow");
  const profile = (value) => readVerifyFlags(fakeEnv({ VERIFY_PROFILE: value })).profile;
  assert.equal(profile("full"), "full");
  assert.equal(profile("FULL "), "full");
  assert.equal(profile("max"), "lite");
  const cache = (value) => readVerifyFlags(fakeEnv({ VERIFY_RESULT_CACHE_MODE: value })).resultCacheMode;
  assert.equal(cache("per-user"), "per-user");
  assert.equal(cache("global"), "off");
  assert.equal(readEnumFlag(undefined, ["a", "b"], "a"), "a");
});

test("STATISTICAL_SIGNAL_PUBLIC has no effect without STATISTICAL_SIGNAL_ENABLED", () => {
  assert.equal(readVerifyFlags(fakeEnv({ STATISTICAL_SIGNAL_PUBLIC: "true" })).statisticalSignalPublic, false);
  const both = readVerifyFlags(fakeEnv({ STATISTICAL_SIGNAL_ENABLED: "true", STATISTICAL_SIGNAL_PUBLIC: "true" }));
  assert.equal(both.statisticalSignalEnabled, true);
  assert.equal(both.statisticalSignalPublic, true);
  assert.equal(readVerifyFlags(fakeEnv({ STATISTICAL_SIGNAL_ENABLED: "true" })).statisticalSignalPublic, false);
});

test("every flag of the slice is read, and each one changes only its own field", () => {
  const changes = {
    VERIFY_V5_ENABLED: ["true", { v5Enabled: true }],
    VERIFY_PROFILE: ["full", { profile: "full" }],
    VERIFY_MAX_CLAIMS: ["2", { maxClaims: 2 }],
    VERIFY_MAX_CREDITS_PER_CHECK: ["4", { maxCreditsPerCheck: 4 }],
    INTERNET_DAILY_MAX_CREDITS: ["10", { internetDailyMaxCredits: 10 }],
    INTERNET_MONTHLY_MAX_CREDITS: ["100", { internetMonthlyMaxCredits: 100 }],
    VERIFY_EXTRACT_ENABLED: ["false", { extractEnabled: false }],
    VERIFY_SCRIPT_VARIANT_QUERY: ["true", { scriptVariantQuery: true }],
    VERIFY_EXACT_ORIGIN_QUERY: ["true", { exactOriginQuery: true }],
    VERIFY_CROSS_LANGUAGE_QUERY: ["true", { crossLanguageQuery: true }],
    VERIFY_LEX_EXTRACT_ENABLED: ["true", { lexExtractEnabled: true }],
    VERIFY_SNIPPET_DECISIVE: ["true", { snippetDecisive: true }],
    VERIFY_UNKNOWN_DOMAINS_AS_SECONDARY: ["true", { unknownDomainsAsSecondary: true }],
    VERIFY_REGISTRY_ALLOW_UNREVIEWED: ["true", { registryAllowUnreviewed: true }],
    VERIFY_UZ_VETOES_MODE: ["enforce", { uzVetoesMode: "enforce" }],
    VERIFY_LANGUAGE_VETO_MODE: ["enforce", { languageVetoMode: "enforce" }],
    VERIFY_RESULT_TTL_SECONDS: ["120", { resultTtlSeconds: 120 }],
    VERIFY_RESULT_CACHE_MODE: ["per-user", { resultCacheMode: "per-user" }],
    VERIFY_RESULT_RATE_LIMIT_MAX: ["5", { resultRateLimitMax: 5 }],
    VERIFY_RESULT_RATE_LIMIT_WINDOW: ["30", { resultRateLimitWindowSeconds: 30 }],
    VERIFY_V5_ANALYZE: ["true", { v5Analyze: true }],
    STATISTICAL_SIGNAL_ENABLED: ["true", { statisticalSignalEnabled: true }],
    TELEGRAM_FORWARD_ORIGIN_ENABLED: ["true", { telegramForwardOriginEnabled: true }],
    TELEGRAM_VERIFY_V5: ["true", { telegramVerifyV5: true }],
  };
  for (const [name, [value, expected]] of Object.entries(changes)) {
    assert.deepEqual({ ...readVerifyFlags(fakeEnv({ [name]: value })) }, { ...DEFAULTS, ...expected }, name);
  }
  // STATISTICAL_SIGNAL_PUBLIC is covered by its own test: it needs STATISTICAL_SIGNAL_ENABLED.
  assert.equal(Object.keys(changes).length + 1, 25);
});
