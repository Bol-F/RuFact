import assert from "node:assert/strict";
import test from "node:test";
import { PLANS, PLAN_IDS, FREE_LIMITS, activeEntitlement, canBuyPlan, isPlanId, limitsFor } from "#src/modules/billing/domain/plans.ts";
import { parseTelegramPaymentUpdate } from "#src/modules/telegram/application/updates.ts";
import { createPlanService, planReference, isPlanPayload, PLAN_PAYLOAD_PREFIX, PlanError } from "#src/modules/billing/application/plan-service.ts";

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
