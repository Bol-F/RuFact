import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { activeEntitlement, canBuyPlan, isPlanId, PLANS, PLAN_DURATION_MS, type Entitlement, type PlanId } from "../domain/plans.ts";
import { isTelegramUserId } from "#src/shared/telegram-identity.ts";

export const PLAN_PAYLOAD_PREFIX = "rufact_plan_v1:";
export const PLAN_PENDING_USABLE_MS = 15 * 60 * 1000;

export type PlanErrorCode = "disabled" | "invalid-input" | "unavailable" | "invalid-payment" | "not-allowed";
export class PlanError extends Error {
  readonly code: PlanErrorCode;
  constructor(code: PlanErrorCode) {
    super(`Plan operation failed: ${code}`);
    this.name = "PlanError";
    this.code = code;
  }
}

export interface PlanTransaction {
  id: string;
  plan: PlanId;
  rank: number;
  amount: number;
  currency: "XTR";
  locale: AppLocale;
  /** Decimal text keeps 52-bit Telegram ids exact through Redis Lua cjson. */
  userId: string;
  createdAt: number;
  expiresAt: number;
  status: "pending" | "approved" | "paid";
  queryId?: string;
  approvedAt?: number;
  paidAt?: number;
  chargeId?: string;
  refundedAt?: number;
}

export type GrantResult =
  | { status: "granted"; entitlement: Entitlement; locale: AppLocale }
  /** "done": this confirmation was processed before. The plan may have ended or been refunded since. */
  | { status: "done" | "invalid" };
export type RefundResult = "refunded" | "unknown" | "already";

export interface PlanStore {
  create(transaction: PlanTransaction): Promise<boolean>;
  approve(input: { id: string; amount: number; userId: number; queryId: string; now: number }): Promise<{ approved: boolean; locale?: AppLocale }>;
  grant(input: { id: string; amount: number; userId: number; chargeId: string; now: number }): Promise<GrantResult>;
  refund(input: { chargeId: string; userId: number; now: number }): Promise<RefundResult>;
  /** Raw record; callers must pass it through activeEntitlement. */
  entitlement(userId: number): Promise<unknown>;
  /** The same for several people in one question, in their order. */
  entitlements(userIds: number[]): Promise<unknown[]>;
}

export interface PlanProvider {
  createInvoice(input: { title: string; description: string; payload: string; amount: number }): Promise<string>;
  answerPreCheckout(queryId: string, approved: boolean, errorMessage?: string): Promise<void>;
  notify(chatId: number, text: string): Promise<void>;
}

export const planPaymentCopy = {
  uz: {
    title: (plan: PlanId) => `RuFact ${plan[0].toUpperCase()}${plan.slice(1)} — 30 kun`,
    description: "Manbalar bo‘yicha tekshirish uchun kengaytirilgan kundalik limit, 30 kun. Avtomatik uzaytirilmaydi.",
    checkoutError: "To‘lov hozir mavjud emas yoki hisob muddati tugagan yoki joriy tarif yuqoriroq. Qayta urinib ko‘ring.",
    activated: (plan: PlanId, until: string) => `✅ ${plan.toUpperCase()} tarifi ${until} gacha faol.\n\nTo‘lov bo‘yicha yordam yoki qaytarish: /paysupport`,
  },
  ru: {
    title: (plan: PlanId) => `RuFact ${plan[0].toUpperCase()}${plan.slice(1)} — 30 дней`,
    description: "Расширенный дневной лимит проверок по источникам на 30 дней. Автопродления нет.",
    checkoutError: "Оплата недоступна, срок счёта истёк или у вас уже действует более высокий тариф. Попробуйте снова.",
    activated: (plan: PlanId, until: string) => `✅ Тариф ${plan.toUpperCase()} действует до ${until}.\n\nПомощь с платежом или возврат: /paysupport`,
  },
  en: {
    title: (plan: PlanId) => `RuFact ${plan[0].toUpperCase()}${plan.slice(1)} — 30 days`,
    description: "Higher daily limit for source checks for 30 days. It does not renew automatically.",
    checkoutError: "Payments are unavailable, the invoice expired, or a higher plan is already active. Try again.",
    activated: (plan: PlanId, until: string) => `✅ ${plan.toUpperCase()} plan is active until ${until}.\n\nPayment help or refund: /paysupport`,
  },
} as const;

export function planReference(payload: unknown): string | null {
  if (typeof payload !== "string" || !payload.startsWith(PLAN_PAYLOAD_PREFIX)) return null;
  const id = payload.slice(PLAN_PAYLOAD_PREFIX.length);
  return /^[A-Za-z0-9_-]{32}$/u.test(id) ? id : null;
}

export function isPlanPayload(payload: unknown): boolean {
  return typeof payload === "string" && payload.startsWith(PLAN_PAYLOAD_PREFIX);
}

function validIdentifier(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000- \u007f]/u.test(value);
}

export interface PlanPreCheckout { queryId: string; userId: number; currency: string; totalAmount: number; invoicePayload: string; languageCode?: string }
export interface PlanPayment { chatId: number; userId: number; currency: string; totalAmount: number; invoicePayload: string; telegramPaymentChargeId: string }

interface PlanDependencies {
  enabled: boolean;
  store: PlanStore | null;
  provider: PlanProvider;
  now: () => number;
  randomReference: () => string;
  /** Called once for every payment that gave somebody a plan. */
  granted?: (userId: number) => void;
}

export function createPlanService(deps: PlanDependencies) {
  return {
    async createPlanInvoice(input: { plan: unknown; locale: AppLocale; telegramUserId: number }): Promise<{ url: string }> {
      if (!deps.enabled || !deps.store) throw new PlanError("disabled");
      if (!isPlanId(input.plan) || !["uz", "ru", "en"].includes(input.locale) || !isTelegramUserId(input.telegramUserId)) {
        throw new PlanError("invalid-input");
      }
      const now = deps.now();
      let current: Entitlement | null;
      try { current = activeEntitlement(await deps.store.entitlement(input.telegramUserId), now); }
      catch { throw new PlanError("unavailable"); }
      if (!canBuyPlan(current, input.plan)) throw new PlanError("not-allowed");
      const id = deps.randomReference();
      if (!/^[A-Za-z0-9_-]{32}$/u.test(id)) throw new PlanError("unavailable");
      const definition = PLANS[input.plan];
      const transaction: PlanTransaction = {
        id, plan: input.plan, rank: definition.rank, amount: definition.stars, currency: "XTR", locale: input.locale,
        userId: String(input.telegramUserId), createdAt: now, expiresAt: now + PLAN_PENDING_USABLE_MS, status: "pending",
      };
      try {
        // Persist first: an invoice without a known record can never be approved.
        if (!await deps.store.create(transaction)) throw new PlanError("unavailable");
        const copy = planPaymentCopy[input.locale];
        const url = await deps.provider.createInvoice({
          title: copy.title(input.plan), description: copy.description, payload: PLAN_PAYLOAD_PREFIX + id, amount: definition.stars,
        });
        if (!/^https:\/\/t\.me\/\$[A-Za-z0-9_-]+$/u.test(url) || url.length > 2048) throw new PlanError("unavailable");
        return { url };
      } catch (error) {
        if (error instanceof PlanError) throw error;
        throw new PlanError("unavailable");
      }
    },

    async handlePreCheckout(event: PlanPreCheckout): Promise<void> {
      if (!validIdentifier(event.queryId, 256)) throw new PlanError("invalid-input");
      let approved = false;
      const language = event.languageCode?.toLowerCase().split("-", 1)[0];
      let locale: AppLocale = language === "ru" || language === "en" ? language : "uz";
      const id = planReference(event.invoicePayload);
      if (deps.enabled && deps.store && id && event.currency === "XTR" && isTelegramUserId(event.userId) &&
          Number.isSafeInteger(event.totalAmount)) {
        try {
          const result = await deps.store.approve({ id, amount: event.totalAmount, userId: event.userId, queryId: event.queryId, now: deps.now() });
          approved = result.approved;
          if (result.locale) locale = result.locale;
        } catch { approved = false; }
      }
      try { await deps.provider.answerPreCheckout(event.queryId, approved, approved ? undefined : planPaymentCopy[locale].checkoutError); }
      catch { throw new PlanError("unavailable"); }
    },

    async handleSuccessfulPayment(event: PlanPayment, formatDate: (ms: number) => string = ms => new Date(ms).toISOString().slice(0, 10)): Promise<void> {
      const id = planReference(event.invoicePayload);
      if (!id || event.currency !== "XTR" || !Number.isSafeInteger(event.totalAmount) || !isTelegramUserId(event.userId) ||
          event.chatId !== event.userId || !validIdentifier(event.telegramPaymentChargeId, 256)) throw new PlanError("invalid-payment");
      // Never inspect `enabled`: a charge that already happened must still be recorded.
      if (!deps.store) throw new PlanError("unavailable");
      let result: GrantResult;
      try {
        result = await deps.store.grant({ id, amount: event.totalAmount, userId: event.userId, chargeId: event.telegramPaymentChargeId, now: deps.now() });
      } catch { throw new PlanError("unavailable"); }
      if (result.status === "invalid") throw new PlanError("invalid-payment");
      if (result.status === "granted") {
        // The right is already stored; a failed message must not undo or retry the grant.
        try {
          deps.granted?.(event.userId);
          await deps.provider.notify(event.chatId, planPaymentCopy[result.locale].activated(result.entitlement.plan, formatDate(result.entitlement.expiresAt)));
        } catch { /* ignored on purpose */ }
      }
    },

    async handleRefund(chargeId: unknown, userId: number): Promise<RefundResult> {
      if (!validIdentifier(chargeId, 256) || !isTelegramUserId(userId)) throw new PlanError("invalid-input");
      // Like a charge, a refund is recorded even while sales are disabled.
      if (!deps.store) throw new PlanError("unavailable");
      try { return await deps.store.refund({ chargeId, userId, now: deps.now() }); }
      catch { throw new PlanError("unavailable"); }
    },

    /** Throws when the database is silent, because "no plan" would be untrue then. */
    async knownEntitlementOf(telegramUserId: number): Promise<Entitlement | null> {
      if (!deps.store || !isTelegramUserId(telegramUserId)) return null;
      return activeEntitlement(await deps.store.entitlement(telegramUserId), deps.now());
    },

    async entitlementOf(telegramUserId: number): Promise<Entitlement | null> {
      if (!deps.store || !isTelegramUserId(telegramUserId)) return null;
      try { return activeEntitlement(await deps.store.entitlement(telegramUserId), deps.now()); }
      catch { return null; }
    },

    /** For the admin panel. Throws when the database is silent, because "no plan" would be untrue then. */
    async entitlementsOf(telegramUserIds: number[]): Promise<(Entitlement | null)[]> {
      if (!deps.store || !telegramUserIds.length) return telegramUserIds.map(() => null);
      const found = await deps.store.entitlements(telegramUserIds);
      return telegramUserIds.map((_, index) => activeEntitlement(found[index], deps.now()));
    },
  };
}

export { PLAN_DURATION_MS };
