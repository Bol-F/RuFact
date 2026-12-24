import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { PLANS, PLAN_IDS, FREE_LIMITS, activeEntitlement, canBuyPlan, isPlanId, limitsFor } from "#src/modules/billing/domain/plans.ts";
import { parseTelegramPaymentUpdate } from "#src/modules/telegram/application/updates.ts";
import { createPlanService, planReference, isPlanPayload, PLAN_PAYLOAD_PREFIX, PlanError } from "#src/modules/billing/application/plan-service.ts";
import { handlePlanInvoiceRequest } from "#src/modules/billing/server/plan-http.ts";
import { createRedisPlanStore } from "#src/modules/billing/infrastructure/plans-store.ts";
import { loadFile } from "../../helpers/load-route.mjs";

const ref = "A".repeat(32);
const NOW = 1_000_000;

function harness({ entitlement = null, storeFails = false, notifyFails = false, url = "https://t.me/$abc_DEF-1" } = {}) {
  const calls = [];
  const created = [];
  const store = {
    create: async tx => { calls.push("create"); created.push(tx); return true; },
    approve: async input => { calls.push("approve"); if (storeFails) throw new Error("down"); return { approved: input.amount === PLANS.plus.stars, locale: "ru" }; },
    grant: async input => {
      calls.push("grant"); if (storeFails) throw new Error("down");
      if (input.chargeId === "bad") return { status: "invalid" };
      return { status: "granted", entitlement: { plan: "plus", expiresAt: NOW + 5 }, locale: "en" };
    },
    refund: async () => "refunded",
    entitlement: async () => { if (storeFails) throw new Error("down"); return entitlement; },
  };
  const provider = {
    createInvoice: async input => { calls.push("invoice"); provider.last = input; return url; },
    answerPreCheckout: async (q, ok, msg) => { calls.push(`answer:${ok}`); provider.answer = { q, ok, msg }; },
    notify: async (chat, text) => { calls.push("notify"); provider.note = { chat, text }; if (notifyFails) throw new Error("x"); },
  };
  const service = createPlanService({ enabled: true, store, provider, now: () => NOW, randomReference: () => ref });
  return { service, calls, created, provider, store };
}

test("plan table is sane and ordered", () => {
  assert.deepEqual([...PLAN_IDS], ["plus", "pro", "ultra"]);
  let last = FREE_LIMITS;
  for (const id of PLAN_IDS) {
    const p = PLANS[id];
    assert.ok(Number.isSafeInteger(p.stars) && p.stars > 0);
    assert.ok(p.dailyChecks > last.dailyChecks && p.windowChecks >= last.windowChecks);
    last = p;
  }
  assert.ok(PLANS.plus.stars < PLANS.pro.stars && PLANS.pro.stars < PLANS.ultra.stars);
});

test("entitlements are read defensively", () => {
  assert.equal(activeEntitlement(null, NOW), null);
  assert.equal(activeEntitlement("plus", NOW), null);
  assert.equal(activeEntitlement({ plan: "gold", expiresAt: NOW + 1 }, NOW), null);
  assert.equal(activeEntitlement({ plan: "pro", expiresAt: NOW }, NOW), null);
  assert.equal(activeEntitlement({ plan: "pro", expiresAt: NaN }, NOW), null);
  assert.deepEqual(activeEntitlement({ plan: "pro", expiresAt: NOW + 1, extra: 1 }, NOW), { plan: "pro", expiresAt: NOW + 1 });
  assert.equal(limitsFor(null), FREE_LIMITS);
  assert.equal(limitsFor({ plan: "ultra", expiresAt: 1 }), PLANS.ultra);
  assert.equal(isPlanId("[object Object]"), false);
  assert.equal(canBuyPlan({ plan: "pro", expiresAt: NOW + 1 }, "plus"), false);
  assert.equal(canBuyPlan({ plan: "pro", expiresAt: NOW + 1 }, "pro"), true);
  assert.equal(canBuyPlan({ plan: "pro", expiresAt: NOW + 1 }, "ultra"), true);
  assert.equal(canBuyPlan(null, "plus"), true);
});

test("payload parsing accepts only the plan prefix and a 32-character reference", () => {
  assert.equal(planReference(PLAN_PAYLOAD_PREFIX + ref), ref);
  assert.equal(planReference(PLAN_PAYLOAD_PREFIX + "short"), null);
  assert.equal(planReference("rufact_support_v1:" + ref), null);
  assert.equal(planReference(null), null);
  assert.equal(isPlanPayload(PLAN_PAYLOAD_PREFIX + "x"), true);
  assert.equal(isPlanPayload("rufact_support_v1:x"), false);
});

test("invoice price comes from the server table and the record is stored before Telegram is called", async () => {
  const h = harness();
  const result = await h.service.createPlanInvoice({ plan: "pro", locale: "ru", telegramUserId: 42 });
  assert.equal(result.url, "https://t.me/$abc_DEF-1");
  assert.deepEqual(h.calls.slice(0, 2), ["create", "invoice"]);
  assert.equal(h.created[0].amount, PLANS.pro.stars);
  assert.equal(h.created[0].userId, "42");
  assert.equal(h.provider.last.amount, PLANS.pro.stars);
  assert.equal(h.provider.last.payload, PLAN_PAYLOAD_PREFIX + ref);
});

test("invoice rejects unknown plans, bad users, lower plans, disabled service and odd URLs", async () => {
  const code = async promise => { try { await promise; return "ok"; } catch (e) { assert.ok(e instanceof PlanError); return e.code; } };
  const h = harness();
  assert.equal(await code(h.service.createPlanInvoice({ plan: "gold", locale: "en", telegramUserId: 42 })), "invalid-input");
  assert.equal(await code(h.service.createPlanInvoice({ plan: "plus", locale: "xx", telegramUserId: 42 })), "invalid-input");
  assert.equal(await code(h.service.createPlanInvoice({ plan: "plus", locale: "en", telegramUserId: -1 })), "invalid-input");
  assert.equal(await code(h.service.createPlanInvoice({ plan: "plus", locale: "en", telegramUserId: 2 ** 53 })), "invalid-input");
  assert.equal(h.calls.length, 0);
  const high = harness({ entitlement: { plan: "ultra", expiresAt: NOW + 10 } });
  assert.equal(await code(high.service.createPlanInvoice({ plan: "plus", locale: "en", telegramUserId: 42 })), "not-allowed");
  assert.equal(high.calls.includes("create"), false);
  const bad = harness({ url: "https://evil.example/$abc" });
  assert.equal(await code(bad.service.createPlanInvoice({ plan: "plus", locale: "en", telegramUserId: 42 })), "unavailable");
  const down = harness({ storeFails: true });
  assert.equal(await code(down.service.createPlanInvoice({ plan: "plus", locale: "en", telegramUserId: 42 })), "unavailable");
  const off = createPlanService({ enabled: false, store: h.store, provider: h.provider, now: () => NOW, randomReference: () => ref });
  assert.equal(await code(off.createPlanInvoice({ plan: "plus", locale: "en", telegramUserId: 42 })), "disabled");
});

test("pre-checkout approves only a matching stored invoice and always answers Telegram", async () => {
  const good = harness();
  await good.service.handlePreCheckout({ queryId: "q", userId: 42, currency: "XTR", totalAmount: PLANS.plus.stars, invoicePayload: PLAN_PAYLOAD_PREFIX + ref });
  assert.equal(good.provider.answer.ok, true);
  const wrongAmount = harness();
  await wrongAmount.service.handlePreCheckout({ queryId: "q", userId: 42, currency: "XTR", totalAmount: 1, invoicePayload: PLAN_PAYLOAD_PREFIX + ref, languageCode: "en-US" });
  assert.equal(wrongAmount.provider.answer.ok, false);
  assert.match(wrongAmount.provider.answer.msg, /срок счёта/);
  const wrongCurrency = harness();
  await wrongCurrency.service.handlePreCheckout({ queryId: "q", userId: 42, currency: "USD", totalAmount: PLANS.plus.stars, invoicePayload: PLAN_PAYLOAD_PREFIX + ref });
  assert.equal(wrongCurrency.provider.answer.ok, false);
  assert.equal(wrongCurrency.calls.includes("approve"), false);
  const down = harness({ storeFails: true });
  await down.service.handlePreCheckout({ queryId: "q", userId: 42, currency: "XTR", totalAmount: PLANS.plus.stars, invoicePayload: PLAN_PAYLOAD_PREFIX + ref });
  assert.equal(down.provider.answer.ok, false);
});

test("successful payment grants first and a failed message never undoes it", async () => {
  const payment = { chatId: 42, userId: 42, currency: "XTR", totalAmount: PLANS.plus.stars, invoicePayload: PLAN_PAYLOAD_PREFIX + ref, telegramPaymentChargeId: "charge-1" };
  const h = harness(), told = [];
  await h.service.handleSuccessfulPayment(payment);
  assert.deepEqual(h.calls, ["grant", "notify"]);
  const telling = createPlanService({ enabled: true, store: h.store, provider: h.provider, now: () => NOW, randomReference: () => ref, granted: id => { told.push(id); } });
  await telling.handleSuccessfulPayment(payment);
  h.store.grant = async () => ({ status: "done", entitlement: { plan: "plus", expiresAt: NOW + 5 }, locale: "en" });
  await telling.handleSuccessfulPayment(payment);
  assert.deepEqual(told, [42], "a payment that Telegram reports twice counts once");
  h.store.grant = harness().store.grant;
  assert.match(h.provider.note.text, /PLUS/);
  const quiet = harness({ notifyFails: true });
  await quiet.service.handleSuccessfulPayment(payment);
  const rejects = async (p, code) => assert.rejects(p, e => e instanceof PlanError && e.code === code);
  await rejects(h.service.handleSuccessfulPayment({ ...payment, chatId: 7 }), "invalid-payment");
  await rejects(h.service.handleSuccessfulPayment({ ...payment, currency: "EUR" }), "invalid-payment");
  await rejects(h.service.handleSuccessfulPayment({ ...payment, telegramPaymentChargeId: "has space" }), "invalid-payment");
  await rejects(h.service.handleSuccessfulPayment({ ...payment, telegramPaymentChargeId: "bad" }), "invalid-payment");
  await rejects(harness({ storeFails: true }).service.handleSuccessfulPayment(payment), "unavailable");
});

test("a confirmation that Telegram repeats is accepted, also when the plan is gone since", async () => {
  // After a refund or the end of the plan the script knows the payment, but there is no plan to report any more.
  const store = createRedisPlanStore({ eval: async () => JSON.stringify({ status: "done" }) }, "plans:");
  const h = harness();
  const service = createPlanService({ enabled: true, store, provider: h.provider, now: () => NOW, randomReference: () => ref });
  await service.handleSuccessfulPayment({ chatId: 42, userId: 42, currency: "XTR", totalAmount: PLANS.plus.stars, invoicePayload: PLAN_PAYLOAD_PREFIX + ref, telegramPaymentChargeId: "charge-1" });
  assert.deepEqual(h.calls, [], "nobody is told a second time");
});

test("a refund hands the script a mark that outlives every confirmation Telegram still keeps", async () => {
  const asked = [];
  const store = createRedisPlanStore({ eval: async (_script, keys, given) => { asked.push([keys, given]); return "unknown"; } }, "plans:");
  assert.equal(await store.refund({ chargeId: "charge-1", userId: 42, now: NOW }), "unknown");
  const [[keys, given]] = asked;
  assert.equal(keys.length, 1);
  assert.match(keys[0], /^plans:charge:[a-f0-9]{64}$/u);
  assert.deepEqual(given, [NOW, "plans:", "42", 2 * 24 * 60 * 60], "Telegram keeps an update for 24 hours at most");
});

test("plans are on sale only with every setting that a sale needs", async () => {
  const { plansEnabled } = await loadFile("src/modules/billing/server/plans.ts");
  const complete = {
    PLANS_ENABLED: "true", PAID_DAILY_MAX_REQUESTS: "50", TELEGRAM_BOT_TOKEN: ["123456789", "a_made_up_token_for_these_tests_only"].join(":"),
    TELEGRAM_WEBHOOK_SECRET: "a".repeat(32), SESSION_SECRET: "test-only-session-secret-with-32-bytes!!", RATE_LIMIT_HASH_SECRET: "x".repeat(32),
    UPSTASH_REDIS_REST_URL: "https://redis.example.invalid", UPSTASH_REDIS_REST_TOKEN: "fake", SUPPORT_CONTACT_URL: "https://t.me/example_support",
  };
  assert.equal(plansEnabled(complete), true);
  for (const name of Object.keys(complete)) assert.equal(plansEnabled({ ...complete, [name]: undefined }), false, `without ${name}`);
  // The same rules as for voluntary support: an address that people can open, and a secret that is long enough to be used.
  for (const url of ["", " ", "http://example.com/help", "https://localhost/help", "https://user:pass@example.com", "example.com"]) {
    assert.equal(plansEnabled({ ...complete, SUPPORT_CONTACT_URL: url }), false, url);
  }
  assert.equal(plansEnabled({ ...complete, RATE_LIMIT_HASH_SECRET: "x".repeat(31) }), false);
  assert.equal(plansEnabled({ ...complete, RATE_LIMIT_HASH_SECRET: ` ${"x".repeat(31)} ` }), false);
});

test("refund and entitlement lookups fail closed to the free level", async () => {
  const h = harness({ entitlement: { plan: "pro", expiresAt: NOW + 1 } });
  assert.equal(await h.service.handleRefund("charge-1", 42), "refunded");
  await assert.rejects(h.service.handleRefund("", 42), e => e instanceof PlanError);
  await assert.rejects(h.service.handleRefund("charge-1", -1), e => e instanceof PlanError);
  assert.deepEqual(await h.service.entitlementOf(42), { plan: "pro", expiresAt: NOW + 1 });
  assert.equal(await h.service.entitlementOf(0), null);
  assert.equal(await harness({ storeFails: true }).service.entitlementOf(42), null);
  assert.equal(await harness({ entitlement: { plan: "pro", expiresAt: NOW - 1 } }).service.entitlementOf(42), null);
});

test("refund service messages are parsed only from private chats with XTR", () => {
  const update = (patch = {}, chat = { id: 42, type: "private" }) => ({
    update_id: 1,
    message: { message_id: 5, chat, refunded_payment: { currency: "XTR", total_amount: PLANS.plus.stars, invoice_payload: PLAN_PAYLOAD_PREFIX + ref, telegram_payment_charge_id: "c1", ...patch } },
  });
  assert.deepEqual(parseTelegramPaymentUpdate(update()), { kind: "refunded_payment", event: { chatId: 42, invoicePayload: PLAN_PAYLOAD_PREFIX + ref, telegramPaymentChargeId: "c1" } });
  assert.equal(parseTelegramPaymentUpdate(update({ currency: "USD" })).kind, "ignored_payment");
  assert.equal(parseTelegramPaymentUpdate(update({ telegram_payment_charge_id: "" })).kind, "ignored_payment");
  assert.equal(parseTelegramPaymentUpdate(update({}, { id: -100, type: "group" })).kind, "ignored_payment");
});

// ---------- The invoice route ----------
const SITE = "https://rufact.example";
function planRequest(body = { plan: "plus", locale: "en" }, headers = {}) {
  return new Request(`${SITE}/api/plan`, {
    method: "POST", headers: { host: "rufact.example", origin: SITE, "content-type": "application/json", cookie: "rufact_agreed=2", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
function routeDependencies(overrides = {}) {
  const calls = [];
  return {
    calls, hasCookie: () => true, session: async () => ({ state: "in", ticket: { id: 42 } }), enabled: () => true,
    limit: async (_request, account) => { calls.push(`counted for ${account}`); return { allowed: true, configured: true }; },
    createInvoice: async input => { calls.push(input); return { url: "https://t.me/$mock_plan" }; },
    ...overrides,
  };
}

test("a plan invoice belongs to the signed-in account, whatever the body says", async () => {
  for (const [body, locale] of [[{ plan: "pro", locale: "en", telegramUserId: 7, stars: 1 }, "en"], [{ plan: "pro", locale: "xx" }, "ru"]]) {
    const deps = routeDependencies();
    const response = await handlePlanInvoiceRequest(planRequest(body), deps);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { url: "https://t.me/$mock_plan" });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(deps.calls, ["counted for 42", { plan: "pro", locale, telegramUserId: 42 }]);
  }
});

test("a plan request is counted only after its origin, sign-in, size and plan were checked", async () => {
  const cases = [
    [403, planRequest(undefined, { origin: "https://elsewhere.example" })],
    [403, planRequest(undefined, { "sec-fetch-site": "cross-site" })],
    [403, planRequest(undefined, { origin: "https://elsewhere.example", cookie: "" })],
    // Without the tick under the current policy nothing is sold, and nobody is asked who it is.
    ...["", "rufact_agreed=1", "rufact_visits=2"].map(cookie => [428, planRequest(undefined, { cookie }), { hasCookie: () => assert.fail("asked who it is") }]),
    [401, planRequest(), { hasCookie: () => false, session: () => assert.fail("a stranger costs a question to the database") }],
    // The signature is good, but the sign-in was ended, asks too often, or nobody can say.
    [401, planRequest(), { session: async () => ({ state: "out" }) }],
    [429, planRequest(), { session: async () => ({ state: "busy" }) }],
    [503, planRequest(), { session: async () => ({ state: "silent" }) }],
    [503, planRequest(), { enabled: () => false }],
    [413, planRequest(" ".repeat(1_001))],
    [413, planRequest(" ".repeat(1_001), { "content-length": "1" })],
    [400, planRequest("")],
    [400, planRequest("{")],
    ...[null, [], 42, {}, { plan: "gold" }, { plan: "PLUS" }, { plan: ["plus"] }].map(body => [400, planRequest(body)]),
  ];
  for (const [index, [status, source, overrides]] of cases.entries()) {
    const deps = routeDependencies(overrides);
    assert.equal((await handlePlanInvoiceRequest(source, deps)).status, status, `case ${index}`);
    assert.deepEqual(deps.calls, [], `case ${index}`);
  }
});

test("a plan request whose body never arrives ends after three seconds and is not counted", async t => {
  const deadline = new AbortController(), waits = [];
  t.mock.method(AbortSignal, "timeout", milliseconds => { waits.push(milliseconds); return deadline.signal; });
  const deps = routeDependencies();
  const waiting = handlePlanInvoiceRequest(new Request(planRequest(), { body: new ReadableStream(), duplex: "half" }), deps);
  assert.deepEqual(waits, [3_000]);
  deadline.abort();
  assert.equal((await waiting).status, 400);
  assert.deepEqual(deps.calls, []);
});

test("a used-up limit, a silent database and a failed invoice give no link and no details", async () => {
  const refuses = answer => ({ limit: answer, createInvoice: () => assert.fail("an invoice in spite of the limit") });
  const fails = error => ({ createInvoice: async () => { throw error; } });
  for (const [status, overrides] of [
    [429, refuses(async () => ({ allowed: false, configured: true }))],
    [503, refuses(async () => ({ allowed: false, configured: false }))],
    [503, refuses(async () => { throw new Error("SECRET"); })],
    [409, fails(new PlanError("not-allowed"))], [400, fails(new PlanError("invalid-input"))],
    [503, fails(new PlanError("disabled"))], [503, fails(new PlanError("unavailable"))], [503, fails(new Error("SECRET"))],
  ]) {
    const response = await handlePlanInvoiceRequest(planRequest(), routeDependencies(overrides));
    assert.equal(response.status, status);
    const answer = await response.json();
    assert.deepEqual(Object.keys(answer), ["error"]);
    assert.doesNotMatch(answer.error, /SECRET/u);
  }
});
