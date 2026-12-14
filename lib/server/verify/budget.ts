import { FLAG_RANGES, readIntegerFlag, type VerifyEnv, type VerifyFlags } from "../../verify/flags.ts";

// An explicitly malformed ceiling must never silently restore a larger spending allowance.
// The names are safe to log. Keep local checks and result recovery available on bad configuration.
export function invalidCreditLimits(env: VerifyEnv) {
  const limits = ["INTERNET_DAILY_MAX_CREDITS", "INTERNET_MONTHLY_MAX_CREDITS",
    "VERIFY_MAX_CREDITS_PER_CHECK", "VERIFY_MAX_CLAIMS"] as const;
  return limits.filter(k => env[k]?.trim() && readIntegerFlag(env[k], FLAG_RANGES[k], null) === null);
}

export interface CreditStore {
  reserve(keys: string[], args: number[]): Promise<boolean>;
}

// All caps must pass before *any* counter changes. No refund after issuing a call whose outcome is unknown.
export const RESERVE_CREDITS = `
for i, key in ipairs(KEYS) do
  local count = tonumber(redis.call('GET', key) or '0')
  if count >= tonumber(ARGV[2*i-1]) then return 0 end
end
for i, key in ipairs(KEYS) do
  if redis.call('INCR', key) == 1 then redis.call('EXPIRE', key, ARGV[2*i]) end
end
return 1`;

export function withinCreditBudget(store: CreditStore, flags: VerifyFlags, namespace: string, now: number) {
  const day = new Date(now).toISOString().slice(0, 10);
  const keys = [namespace + ":day:" + day];
  const args = [flags.internetDailyMaxCredits, 2 * 86400];
  if (flags.internetMonthlyMaxCredits !== null) {
    keys.push(namespace + ":month:" + day.slice(0, 7));
    args.push(flags.internetMonthlyMaxCredits, 32 * 86400);
  }
  return store.reserve(keys, args);
}
