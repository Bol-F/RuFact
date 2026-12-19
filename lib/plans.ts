/** Public plan table. Prices and limits are decided here on the server side only; the client never chooses an amount. */
export const PLAN_IDS = ["plus", "pro", "ultra"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export const PLAN_DURATION_DAYS = 30;
export const PLAN_DURATION_MS = PLAN_DURATION_DAYS * 24 * 60 * 60 * 1000;

export interface PlanLimits {
  /** Source checks per UTC day. */
  dailyChecks: number;
  /** Source checks per 5 minutes. */
  windowChecks: number;
}

export interface PlanDefinition extends PlanLimits {
  stars: number;
  /** Higher rank wins; a lower plan cannot be bought on top of a higher active one. */
  rank: number;
}

export const PLANS: Readonly<Record<PlanId, PlanDefinition>> = {
  plus: { stars: 150, dailyChecks: 15, windowChecks: 10, rank: 1 },
  pro: { stars: 400, dailyChecks: 50, windowChecks: 20, rank: 2 },
  ultra: { stars: 1000, dailyChecks: 150, windowChecks: 40, rank: 3 },
};

export const FREE_LIMITS: Readonly<PlanLimits> = { dailyChecks: 3, windowChecks: 5 };

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && (PLAN_IDS as readonly string[]).includes(value);
}

export interface Entitlement {
  plan: PlanId;
  /** Epoch milliseconds. */
  expiresAt: number;
}

/** The plan in force now, or null for the free level. Never trusts a malformed record. */
export function activeEntitlement(value: unknown, now: number): Entitlement | null {
  if (!value || typeof value !== "object") return null;
  const { plan, expiresAt } = value as Record<string, unknown>;
  if (!isPlanId(plan) || typeof expiresAt !== "number" || !Number.isFinite(expiresAt) || expiresAt <= now) return null;
  return { plan, expiresAt };
}

export function limitsFor(entitlement: Entitlement | null): PlanLimits {
  return entitlement ? PLANS[entitlement.plan] : FREE_LIMITS;
}

/** A lower plan may not be bought on top of a higher active one; same or higher is fine. */
export function canBuyPlan(current: Entitlement | null, target: PlanId): boolean {
  return !current || PLANS[target].rank >= PLANS[current.plan].rank;
}
