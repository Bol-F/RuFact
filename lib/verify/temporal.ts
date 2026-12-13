import type { ClaimVerdict, UnverifiedReason } from "./contract.ts";

export function calendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function tashkentDate(instant: number) {
  return new Date(instant + 5 * 3600_000).toISOString().slice(0, 10);
}

export interface Timeline {
  // The publication date cannot establish a provision's effective date or an event's date.
  published?: string;
  effectiveFrom?: string;
  effectiveTo?: string;
  // Only from reviewed data about the same subject and provision.
  replacedOn?: string;
  checkedThrough?: string;
}

export function timeGate(proposed: ClaimVerdict, asOf: string, period: Timeline, current: boolean):
  { verdict: ClaimVerdict; reason?: UnverifiedReason } {
  const unsure = (reason: UnverifiedReason) => ({ verdict: "UNVERIFIED" as const, reason });
  const { published, effectiveFrom, effectiveTo, replacedOn, checkedThrough } = period;
  if (!calendarDate(asOf) || !Object.values(period).every(x => x === undefined || calendarDate(x)) ||
      (effectiveFrom && effectiveTo && effectiveTo < effectiveFrom) ||
      (effectiveFrom && replacedOn && replacedOn <= effectiveFrom)) return unsure("date-ambiguous");
  const expired = (effectiveTo && effectiveTo < asOf) || (replacedOn && replacedOn <= asOf);
  if (proposed === "OUTDATED") {
    return current && expired && effectiveFrom && effectiveFrom <= asOf && checkedThrough && checkedThrough >= asOf
      ? { verdict: proposed } : unsure("evidence-may-be-outdated");
  }
  if (expired || (effectiveFrom && effectiveFrom > asOf)) return unsure("date-mismatch");
  if (current && (!checkedThrough || checkedThrough < asOf)) {
    if (!published) return unsure("evidence-may-be-outdated");
    if (published < asOf) return unsure("evidence-older-than-claim");
    if (published > asOf) return unsure("date-mismatch");
  }
  return { verdict: proposed };
}

// An archive gap is acceptable only when the reviewed calendar covers every skipped date.
// A fixed weekend rule is unsafe for transferred working days.
export function applicableRateDate(requested: string, actual: string, closureDates: ReadonlySet<string>) {
  if (!calendarDate(requested) || !calendarDate(actual) || actual > requested) return false;
  const day = 86_400_000;
  const gap = (Date.parse(requested) - Date.parse(actual)) / day;
  if (gap > 10) return false;
  for (let i = 0; i < gap; i++) {
    if (!closureDates.has(new Date(Date.parse(requested) - day * i).toISOString().slice(0, 10))) return false;
  }
  return true;
}
