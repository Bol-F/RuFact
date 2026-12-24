import { createHash } from "node:crypto";
import type { Redis } from "@upstash/redis";
import { PLAN_DURATION_MS } from "../domain/plans.ts";
import { PLAN_EARLY_REFUND_RETENTION_SECONDS, PLAN_PENDING_RETENTION_SECONDS, PLAN_RECEIPT_RETENTION_SECONDS } from "../domain/retention.ts";
import type { GrantResult, PlanStore, PlanTransaction, RefundResult } from "../application/plan-service.ts";

// Every state change is one bounded atomic script: no read/modify/write race between webhook retries.
export const PLAN_APPROVE_SCRIPT = `-- rufact-plan-approve-v1
local raw = redis.call('GET', KEYS[1])
if not raw then return cjson.encode({approved=false}) end
local ok, tx = pcall(cjson.decode, raw)
if not ok or type(tx) ~= 'table' then return cjson.encode({approved=false}) end
local amount, user, now = tonumber(ARGV[2]), ARGV[3], tonumber(ARGV[5])
if tx.id ~= ARGV[1] or tx.currency ~= 'XTR' or tx.amount ~= amount or tx.userId ~= user or
  type(tx.expiresAt) ~= 'number' or now >= tx.expiresAt then
  return cjson.encode({approved=false, locale=tx.locale})
end
if tx.status == 'approved' then
  return cjson.encode({approved=(tx.queryId == ARGV[4]), locale=tx.locale})
end
if tx.status ~= 'pending' then return cjson.encode({approved=false, locale=tx.locale}) end
-- A lower plan on top of a higher active one is refused here too (the invoice route checks first).
local entRaw = redis.call('GET', KEYS[2])
if entRaw then
  local eok, ent = pcall(cjson.decode, entRaw)
  if eok and type(ent) == 'table' and type(ent.expiresAt) == 'number' and ent.expiresAt > now and
    type(ent.rank) == 'number' and ent.rank > tx.rank then
    return cjson.encode({approved=false, locale=tx.locale})
  end
end
tx.status, tx.queryId, tx.approvedAt = 'approved', ARGV[4], now
redis.call('SET', KEYS[1], cjson.encode(tx), 'EX', ARGV[6])
return cjson.encode({approved=true, locale=tx.locale})
`;

export const PLAN_GRANT_SCRIPT = `-- rufact-plan-grant-v3
local raw = redis.call('GET', KEYS[1])
if not raw then return cjson.encode({status='invalid'}) end
local ok, tx = pcall(cjson.decode, raw)
if not ok or type(tx) ~= 'table' then return cjson.encode({status='invalid'}) end
local amount, user, now, duration = tonumber(ARGV[2]), ARGV[3], tonumber(ARGV[5]), tonumber(ARGV[6])
if tx.id ~= ARGV[1] or tx.currency ~= 'XTR' or tx.amount ~= amount or tx.userId ~= user or
  type(tx.approvedAt) ~= 'number' or type(tx.rank) ~= 'number' then
  return cjson.encode({status='invalid'})
end
local previous = redis.call('GET', KEYS[2])
-- The mark of a refund that came before this confirmation, see the refund script. A reference never contains a colon.
local refundedUser, refundedAt = string.match(previous or '', '^refunded:(%d+):(%d+)$')
if refundedUser == user and tx.status == 'approved' then
  tx.status, tx.paidAt, tx.chargeId, tx.queryId, tx.refundedAt = 'paid', now, ARGV[4], nil, tonumber(refundedAt)
  local receipt = cjson.encode(tx)
  redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[7])
  redis.call('SET', KEYS[1], receipt, 'EX', ARGV[7])
  return cjson.encode({status='done', locale=tx.locale})
end
if previous and previous ~= ARGV[1] then return cjson.encode({status='invalid'}) end
local entRaw = redis.call('GET', KEYS[3])
local ent = nil
if entRaw then
  local eok, decoded = pcall(cjson.decode, entRaw)
  if eok and type(decoded) == 'table' and type(decoded.rank) == 'number' then ent = decoded end
end
if tx.status == 'paid' then
  if tx.chargeId ~= ARGV[4] then return cjson.encode({status='invalid'}) end
  -- Telegram repeats a confirmation until it is accepted. This payment did its work the first time, whatever became of
  -- the plan since: a refund or its end must not turn the repetition into an error.
  return cjson.encode({status='done', plan=ent and ent.plan, expiresAt=ent and ent.expiresAt, locale=tx.locale})
end
if tx.status ~= 'approved' or previous then return cjson.encode({status='invalid'}) end
tx.status, tx.paidAt, tx.chargeId, tx.queryId = 'paid', now, ARGV[4], nil
local active = ent and type(ent.expiresAt) == 'number' and ent.expiresAt > now
local plan, startsAt, rank, stars, periods = tx.plan, now, tx.rank, tx.amount, {}
if active and ent.rank >= tx.rank then
  -- Same plan renews from the current end. A lower plan paid for while a higher one is active (both invoices
  -- were approved before either was paid) extends the higher plan only pro rata to what was paid.
  if ent.rank > tx.rank and type(ent.stars) == 'number' and ent.stars > 0 then
    duration = math.floor(duration * tx.amount / ent.stars)
  end
  plan, startsAt, rank, stars = ent.plan, ent.expiresAt, ent.rank, ent.stars or tx.amount
  for _, period in ipairs(type(ent.periods) == 'table' and ent.periods or {}) do
    if type(period) == 'table' and type(period.ms) == 'number' and type(period.endsAt) == 'number' and
      period.endsAt > now then periods[#periods + 1] = period end
  end
end
local expiresAt = startsAt + duration
-- The paid periods in their order, so that a refund finds what is left of its own one. An upgrade begins a new list.
periods[#periods + 1] = {id=tx.id, ms=duration, endsAt=expiresAt}
-- Redis does not undo a script that fails half-way, so everything is computed before the first write.
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[7])
redis.call('SET', KEYS[1], cjson.encode(tx), 'EX', ARGV[7])
redis.call('SET', KEYS[3], cjson.encode({plan=plan, rank=rank, stars=stars, expiresAt=expiresAt, chargeId=ARGV[4], periods=periods}), 'EX', math.ceil((expiresAt - now) / 1000) + 86400)
return cjson.encode({status='granted', plan=plan, expiresAt=expiresAt, locale=tx.locale})
`;

export const PLAN_REFUND_SCRIPT = `-- rufact-plan-refund-v3
local id = redis.call('GET', KEYS[1])
if not id then
  -- Telegram does not promise the order of updates. The mark makes a confirmation that comes later grant nothing.
  redis.call('SET', KEYS[1], 'refunded:' .. ARGV[3] .. ':' .. ARGV[1], 'EX', ARGV[4])
  return 'unknown'
end
local raw = redis.call('GET', ARGV[2] .. 'transaction:' .. id)
if not raw then return 'unknown' end
local ok, tx = pcall(cjson.decode, raw)
if not ok or type(tx) ~= 'table' or tx.status ~= 'paid' then return 'unknown' end
if tx.userId ~= ARGV[3] then return 'unknown' end
if tx.refundedAt then return 'already' end
local now = tonumber(ARGV[1])
tx.refundedAt = now
local entKey = ARGV[2] .. 'entitlement:' .. tx.userId
local entRaw = redis.call('GET', entKey)
local unused, periods, ent = 0, {}, nil
if entRaw then
  local eok, decoded = pcall(cjson.decode, entRaw)
  if eok and type(decoded) == 'table' and type(decoded.expiresAt) == 'number' and type(decoded.periods) == 'table' then
    ent = decoded
    -- Only the unused part of this payment's own period is taken back; the periods after it begin that much earlier.
    -- A period that is over, or that an upgrade discarded, has nothing left, so a refund never cuts what others paid for.
    for _, period in ipairs(ent.periods) do
      if type(period) == 'table' and type(period.ms) == 'number' and type(period.endsAt) == 'number' then
        if period.id == id then unused = math.max(0, math.min(period.ms, period.endsAt - now))
        else
          period.endsAt = period.endsAt - unused
          periods[#periods + 1] = period
        end
      end
    end
  end
end
-- As in the grant, nothing is written before everything is computed.
redis.call('SET', ARGV[2] .. 'transaction:' .. id, cjson.encode(tx), 'KEEPTTL')
if unused > 0 then
  ent.expiresAt, ent.periods = ent.expiresAt - unused, periods
  if ent.expiresAt <= now then redis.call('DEL', entKey)
  else redis.call('SET', entKey, cjson.encode(ent), 'EX', math.ceil((ent.expiresAt - now) / 1000) + 86400) end
end
return 'refunded'
`;

function resultObject(value: unknown): Record<string, unknown> {
  const parsed: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Plan storage returned an invalid result");
  return parsed as Record<string, unknown>;
}

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const LOCALES = ["uz", "ru", "en"];

export function createRedisPlanStore(redis: Pick<Redis, "set" | "get" | "mget" | "eval">, prefix: string): PlanStore {
  const transactionKey = (id: string) => `${prefix}transaction:${id}`;
  const entitlementKey = (userId: number | string) => `${prefix}entitlement:${userId}`;
  const chargeKey = (chargeId: string) => `${prefix}charge:${sha(chargeId)}`;
  return {
    create: async (transaction: PlanTransaction) =>
      await redis.set(transactionKey(transaction.id), transaction, { nx: true, ex: PLAN_PENDING_RETENTION_SECONDS }) === "OK",
    approve: async input => {
      const result = resultObject(await redis.eval(PLAN_APPROVE_SCRIPT, [transactionKey(input.id), entitlementKey(input.userId)], [
        input.id, input.amount, String(input.userId), input.queryId, input.now, PLAN_RECEIPT_RETENTION_SECONDS,
      ]));
      if (typeof result.approved !== "boolean") throw new Error("Plan storage returned an invalid result");
      const locale = LOCALES.includes(String(result.locale)) ? result.locale as "uz" | "ru" | "en" : undefined;
      return { approved: result.approved, ...(locale ? { locale } : {}) };
    },
    grant: async (input): Promise<GrantResult> => {
      const result = resultObject(await redis.eval(PLAN_GRANT_SCRIPT,
        [transactionKey(input.id), chargeKey(input.chargeId), entitlementKey(input.userId)], [
          input.id, input.amount, String(input.userId), input.chargeId, input.now, PLAN_DURATION_MS, PLAN_RECEIPT_RETENTION_SECONDS,
        ]));
      if (result.status === "invalid" || result.status === "done") return { status: result.status };
      if (result.status !== "granted" || typeof result.plan !== "string" ||
          typeof result.expiresAt !== "number" || !LOCALES.includes(String(result.locale))) throw new Error("Plan storage returned an invalid result");
      if (result.plan !== "plus" && result.plan !== "pro" && result.plan !== "ultra") throw new Error("Plan storage returned an invalid result");
      return { status: "granted", entitlement: { plan: result.plan, expiresAt: result.expiresAt }, locale: result.locale as "uz" | "ru" | "en" };
    },
    refund: async (input): Promise<RefundResult> => {
      const result = await redis.eval(PLAN_REFUND_SCRIPT, [chargeKey(input.chargeId)], [
        input.now, prefix, String(input.userId), PLAN_EARLY_REFUND_RETENTION_SECONDS,
      ]);
      if (result === "refunded" || result === "unknown" || result === "already") return result;
      throw new Error("Plan storage returned an invalid result");
    },
    entitlement: async userId => {
      const raw = await redis.get(entitlementKey(userId));
      return typeof raw === "string" ? JSON.parse(raw) : raw;
    },
    entitlements: async userIds => (await redis.mget<unknown[]>(userIds.map(entitlementKey))).map(raw => typeof raw === "string" ? JSON.parse(raw) : raw),
  };
}
