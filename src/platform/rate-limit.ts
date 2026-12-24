import { createHash, createHmac } from "node:crypto";
import { isIPv6 } from "node:net";

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { createDailyLimit } from "./daily-limit.ts";

const DEFAULT_LIMIT = 10;
const DEFAULT_WINDOW_SECONDS = 60;
const DEFAULT_EXTRACT_LIMIT = 4;
const DEFAULT_EXTRACT_WINDOW_SECONDS = 60;
const DEFAULT_INTERNET_LIMIT = 5;
const DEFAULT_INTERNET_WINDOW_SECONDS = 300;
const DEFAULT_INTERNET_DAILY_LIMIT = 30;
/**
 * Tavily's free plan gives 1,000 credits a calendar month. The free checks cannot reach this (30 a day), but plan
 * holders draw from a pool of their own, so without one ceiling over all of them the site could run out mid-month.
 */
const DEFAULT_INTERNET_MONTHLY_CREDITS = 950;
const DEFAULT_CHAT_LIMIT = 5;
const DEFAULT_CHAT_WINDOW_SECONDS = 300;
const DEFAULT_CHAT_DAILY_LIMIT = 100;
const DEFAULT_SUPPORT_LIMIT = 5;
const DEFAULT_SUPPORT_WINDOW_SECONDS = 600;
const DEFAULT_SUPPORT_DAILY_LIMIT = 100;
/**
 * How often one address may ask in a UTC day, and how often a payer may be refused. The database is a free plan with 500,000
 * commands a month for the whole site, and a window of a minute starts again 1,440 times a day. On its own it lets one
 * address use up the month in three days, or in three hours with a thousand requests at the same moment, because each
 * of those asks the database. Whoever is signed in is counted in account-limits.ts, whoever writes to the bot in
 * daily-messages.ts. What a request costs, and how much a busy shared address needs: docs/SECURITY.md.
 */
const REQUESTS_PER_DAY = {
  analyze: 200, extract: 150, "verify-result": 200, "invoice-site": 20, "refused-payment": 20,
} as const;
type DailyScope = keyof typeof REQUESTS_PER_DAY;
/** Checks together with questions to the chat, and uploads. Nobody has to sign in for them. */
export type OpenRequestKind = "analyze" | "extract";
const REDIS_REQUEST_TIMEOUT_MS = 2_500;
const RATE_LIMIT_TIMEOUT_MS = 3_000;

type RateLimitScope = "analyze" | "extract" | "internet" | "internet-global" | "chat" | "chat-global" | "telegram" | "support" | "support-account" | "support-global" | "verify-result";

interface MemoryWindow {
  count: number;
  reset: number;
}

export interface AnalysisRateLimit {
  allowed: boolean;
  configured: boolean;
  limit: number;
  remaining: number;
  reset: number;
  /** Set when a plan holder's check was counted in the paid pool, so that its second search is counted there too. */
  paid?: boolean;
}

const memoryWindows = new Map<string, MemoryWindow>();
const distributedLimiters = new Map<string, Ratelimit>();
const dailyLimits = new Map(Object.entries(REQUESTS_PER_DAY).map(([scope, limit]) => [scope, createDailyLimit(limit)]));
let countingRedis: Redis | undefined;

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function rateLimitSettings(scope: RateLimitScope) {
  if (scope === "verify-result") {
    return {
      limit: Math.min(600, positiveInteger(process.env.VERIFY_RESULT_RATE_LIMIT_MAX, 30)),
      windowSeconds: Math.max(10, Math.min(3600, positiveInteger(process.env.VERIFY_RESULT_RATE_LIMIT_WINDOW, 60))),
    };
  }
  if (scope === "support") {
    return {
      limit: positiveInteger(process.env.SUPPORT_RATE_LIMIT_MAX, DEFAULT_SUPPORT_LIMIT),
      windowSeconds: positiveInteger(process.env.SUPPORT_RATE_LIMIT_WINDOW_SECONDS, DEFAULT_SUPPORT_WINDOW_SECONDS),
    };
  }
  if (scope === "support-global" || scope === "support-account") {
    const daily = positiveInteger(process.env.SUPPORT_DAILY_LIMIT, DEFAULT_SUPPORT_DAILY_LIMIT);
    // One Telegram account gets a tenth of the day, rounded up: 10 of 100.
    return { limit: scope === "support-account" ? Math.ceil(daily / 10) : daily, windowSeconds: 86_400 };
  }
  if (scope === "telegram") {
    return { limit: 10, windowSeconds: 60 };
  }
  if (scope === "extract") {
    return {
      limit: positiveInteger(
        process.env.EXTRACT_RATE_LIMIT_MAX_REQUESTS,
        DEFAULT_EXTRACT_LIMIT,
      ),
      windowSeconds: positiveInteger(
        process.env.EXTRACT_RATE_LIMIT_WINDOW_SECONDS,
        DEFAULT_EXTRACT_WINDOW_SECONDS,
      ),
    };
  }
  if (scope === "internet") {
    return {
      limit: positiveInteger(
        process.env.INTERNET_RATE_LIMIT_MAX_REQUESTS,
        DEFAULT_INTERNET_LIMIT,
      ),
      windowSeconds: positiveInteger(
        process.env.INTERNET_RATE_LIMIT_WINDOW_SECONDS,
        DEFAULT_INTERNET_WINDOW_SECONDS,
      ),
    };
  }
  if (scope === "chat") {
    return {
      limit: positiveInteger(process.env.CHAT_RATE_LIMIT_MAX_REQUESTS, DEFAULT_CHAT_LIMIT),
      windowSeconds: positiveInteger(process.env.CHAT_RATE_LIMIT_WINDOW_SECONDS, DEFAULT_CHAT_WINDOW_SECONDS),
    };
  }
  if (scope === "chat-global") {
    return {
      limit: positiveInteger(process.env.CHAT_DAILY_MAX_REQUESTS, DEFAULT_CHAT_DAILY_LIMIT),
      windowSeconds: 86_400,
    };
  }
  if (scope === "internet-global") {
    return {
      limit: positiveInteger(
        process.env.INTERNET_DAILY_MAX_REQUESTS,
        DEFAULT_INTERNET_DAILY_LIMIT,
      ),
      windowSeconds: 86_400,
    };
  }
  return {
    limit: positiveInteger(process.env.RATE_LIMIT_MAX_REQUESTS, DEFAULT_LIMIT),
    windowSeconds: positiveInteger(
      process.env.RATE_LIMIT_WINDOW_SECONDS,
      DEFAULT_WINDOW_SECONDS,
    ),
  };
}

export function redisCredentials(env: NodeJS.ProcessEnv = process.env) {
  const url = (
    env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL
  )?.trim();
  const token = (
    env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN
  )?.trim();

  return url && token ? { url, token } : null;
}

/** The connection for counters that the limiter library does not keep: the requests of a day and the credits of a month. */
const redisForCounters = (credentials: { url: string; token: string }) =>
  countingRedis ??= new Redis({ ...credentials, retry: false, signal: () => AbortSignal.timeout(REDIS_REQUEST_TIMEOUT_MS) });

export function clientAddress(request: Request) {
  const forwarded = (
    request.headers.get("x-vercel-forwarded-for") ??
    request.headers.get("x-forwarded-for")
  )
    ?.split(",", 1)[0]
    ?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "local";
}

/** With IPv6 one connection has 2^64 addresses or more to choose from, so its first half names the visitor. */
function networkOf(address: string) {
  if (!isIPv6(address)) return address;
  const [left, right = []] = address.split("::").map(half => half.split(":").filter(Boolean).map(group => Number.parseInt(group, 16).toString(16)));
  const network = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right].slice(0, 4).join(":");
  // Only an IPv4 address that is written as IPv6 begins like this.
  return network === "0:0:0:0" ? address : network;
}

function identifierFor(request: Request, client = networkOf(clientAddress(request))) {
  const secret = process.env.RATE_LIMIT_HASH_SECRET?.trim();

  if (process.env.NODE_ENV === "production" && (!secret || secret.length < 32)) {
    return null;
  }

  return secret
    ? createHmac("sha256", secret).update(client, "utf8").digest("hex")
    : createHash("sha256").update(client, "utf8").digest("hex");
}

/** Hashed client identity for per-client counters kept outside this module (plan gate). */
export async function rateLimitIdentifier(request: Request): Promise<string | null> {
  return identifierFor(request);
}

export function consumeMemoryLimit(
  identifier: string,
  now: number,
  limit: number,
  windowSeconds: number,
): AnalysisRateLimit {
  const existing = memoryWindows.get(identifier);
  const window =
    existing && existing.reset > now
      ? existing
      : { count: 0, reset: now + windowSeconds * 1_000 };
  window.count += 1;
  memoryWindows.set(identifier, window);

  if (memoryWindows.size > 2_000) {
    for (const [key, value] of memoryWindows) {
      if (value.reset <= now) memoryWindows.delete(key);
    }
  }

  return {
    allowed: window.count <= limit,
    configured: true,
    limit,
    remaining: Math.max(0, limit - window.count),
    reset: window.reset,
  };
}

const safeNamespace = (value: string | undefined) => value?.trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 48);

/** Provider accounts may be shared by several deployments: their common counters then share a namespace too. */
const providerNamespace = () => safeNamespace(process.env.PROVIDER_BUDGET_NAMESPACE) || safeNamespace(process.env.RATE_LIMIT_NAMESPACE) || "rufact";

function getDistributedLimiter(
  scope: RateLimitScope,
  limit: number,
  windowSeconds: number,
) {
  const namespace = scope === "internet-global" || scope === "chat-global"
    ? providerNamespace()
    : safeNamespace(process.env.RATE_LIMIT_NAMESPACE) || "rufact";
  const cacheKey = `${namespace}:${scope}:${limit}:${windowSeconds}`;
  const existing = distributedLimiters.get(cacheKey);
  if (existing) return existing;

  const credentials = redisCredentials();
  if (!credentials) return null;

  const limiter = new Ratelimit({
    redis: new Redis({
      ...credentials,
      retry: false,
      signal: () => AbortSignal.timeout(REDIS_REQUEST_TIMEOUT_MS),
    }),
    limiter:
      scope === "internet-global" || scope === "support-global" || scope === "support-account" || scope === "chat-global"
        ? Ratelimit.fixedWindow(limit, `${windowSeconds} s`)
        : Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
    prefix: `${namespace}:${scope}`,
    analytics: false,
    timeout: RATE_LIMIT_TIMEOUT_MS,
  });
  distributedLimiters.set(cacheKey, limiter);
  return limiter;
}

async function rateLimitRequest(
  request: Request,
  scope: RateLimitScope,
  identifierOverride?: string,
): Promise<AnalysisRateLimit> {
  const { limit, windowSeconds } = rateLimitSettings(scope);
  const identifier = identifierOverride ?? identifierFor(request);
  if (!identifier) {
    return { allowed: false, configured: false, limit, remaining: 0, reset: 0 };
  }

  const scopedIdentifier = `${scope}:${identifier}`;
  const limiter = getDistributedLimiter(scope, limit, windowSeconds);
  if (limiter) {
    try {
      const result = await limiter.limit(scopedIdentifier);
      if (result.reason === "timeout") {
        return { allowed: false, configured: false, limit, remaining: 0, reset: 0 };
      }
      return {
        allowed: result.success,
        configured: true,
        limit: result.limit,
        remaining: result.remaining,
        reset: result.reset,
      };
    } catch {
      return { allowed: false, configured: false, limit, remaining: 0, reset: 0 };
    }
  }

  if (process.env.NODE_ENV === "production") {
    return { allowed: false, configured: false, limit, remaining: 0, reset: 0 };
  }

  return consumeMemoryLimit(
    scopedIdentifier,
    Date.now(),
    limit,
    windowSeconds,
  );
}

const turnOfToday = (scope: DailyScope, identifier: string) =>
  dailyLimits.get(scope)!(`${safeNamespace(process.env.RATE_LIMIT_NAMESPACE) || "rufact"}:day:${scope}:${identifier}`);

/** The refusal of a day that is used up. It ends when the next one begins. */
const usedUpToday = (limit: number): AnalysisRateLimit =>
  ({ allowed: false, configured: true, limit, remaining: 0, reset: Date.parse(new Date().toISOString().slice(0, 10)) + 86_400_000 });

/**
 * Counts one request of the day. Null when it may go on; otherwise the refusal. Ask this before any other limit: each
 * server remembers whose day is used up, so a refusal here costs no command, while every other one does.
 */
async function refusedToday(scope: DailyScope, identifier: string | null): Promise<AnalysisRateLimit | null> {
  const credentials = redisCredentials();
  // Without a database there is nothing to protect. The limit that is asked next also refuses whoever has no identifier.
  if (!credentials || !identifier) return null;
  const limit = REQUESTS_PER_DAY[scope];
  const refusal = usedUpToday(limit);
  try {
    return await turnOfToday(scope, identifier)?.count(redisForCounters(credentials)) ? null : refusal;
  } catch {
    return { allowed: false, configured: false, limit, remaining: 0, reset: 0 };
  }
}

/**
 * Asks whether a payment may go on. Payments never meet a limit, so somebody could press "Pay" on an expired invoice all
 * day, and each time costs the database something. Only such refusals count here: after 20 in a day the payer is refused
 * without a question. An approval gives its turn back, and so does a question without an answer: a database that is silent
 * for a while must not refuse a payer for the rest of the day. Trouble with the counter changes no answer.
 *
 * Telegram waits ten seconds for the answer, and counting can take longer than what is left of them. So `later` counts a
 * refusal after the answer. Until then the turn stays taken, so this server never lets more than 20 through.
 */
export async function limitRefusedPayments<Answer extends { approved: boolean }>(telegramUserId: number, approve: () => Promise<Answer>, later: (what: string, work: () => Promise<unknown>) => void) {
  const credentials = redisCredentials();
  const payer = identifierFor(new Request("https://telegram.invalid"), `telegram:${telegramUserId}`);
  if (!credentials || !payer) return approve();
  const turn = turnOfToday("refused-payment", payer);
  if (!turn) return { approved: false };
  const answer = await approve().catch(error => { turn.giveBack(); throw error; });
  if (answer.approved) turn.giveBack();
  else later("Counting a refused payment", () => turn.count(redisForCounters(credentials)).catch(() => undefined));
  return answer;
}

/** The day and the minute of an address. A route asks `limitVisitor` in visitor-limits.ts, which knows who is signed in. */
export const refusedAddressToday = (request: Request, kind: OpenRequestKind) => refusedToday(kind, identifierFor(request));
export const rateLimitAddress = (request: Request, kind: OpenRequestKind) => rateLimitRequest(request, kind);

/** Fetching a finished v2 check again. The check itself is counted like every other one. */
export const rateLimitVerificationResult = async (request: Request) =>
  await refusedToday("verify-result", identifierFor(request)) ?? rateLimitRequest(request, "verify-result");

export async function rateLimitInternetRequest(request: Request) {
  const perClient = await rateLimitRequest(request, "internet");
  if (!perClient.configured || !perClient.allowed) return perClient;

  return rateLimitRequest(request, "internet-global", "daily-provider-budget");
}

/** Unset means the default. Zero stops every search, and a value that is no number must never mean "the full default". */
function monthlyCredits(value = process.env.INTERNET_MONTHLY_MAX_CREDITS?.trim()): number | null {
  if (!value) return DEFAULT_INTERNET_MONTHLY_CREDITS;
  return /^\d{1,7}$/u.test(value) ? Number(value) : null;
}

/** Redis runs this as one step: all ceilings are read before any counter moves, so parallel checks cannot pass one. */
const RESERVE_CREDITS = `
for i, key in ipairs(KEYS) do
  local count = tonumber(redis.call('GET', key) or '0')
  if count >= tonumber(ARGV[2*i-1]) then return 0 end
end
for i, key in ipairs(KEYS) do
  if redis.call('INCR', key) == 1 then redis.call('EXPIRE', key, ARGV[2*i]) end
end
return 1`;

/**
 * Takes one search credit from the month's allowance, for every search of the site and the bot: free, paid and second.
 * Call it before the search. A credit is not given back, because a search that failed may still have been charged.
 */
export async function reserveMonthlyCredit(now = Date.now()): Promise<"ok" | "used-up" | "unavailable"> {
  const limit = monthlyCredits();
  if (limit === null) return "unavailable";
  if (limit === 0) return "used-up";
  const month = new Date(now).toISOString().slice(0, 7);
  const key = `${providerNamespace()}:credits:month:${month}`;
  const credentials = redisCredentials();
  if (!credentials) {
    if (process.env.NODE_ENV === "production") return "unavailable";
    return consumeMemoryLimit(key, now, limit, 32 * 86_400).allowed ? "ok" : "used-up";
  }
  try {
    return Number(await redisForCounters(credentials).eval(RESERVE_CREDITS, [key], [limit, 32 * 86_400])) === 1 ? "ok" : "used-up";
  } catch {
    return "unavailable";
  }
}

const sharedDay = () => rateLimitRequest(new Request("https://second-search.invalid"), "internet-global", "daily-provider-budget");

/**
 * One more search inside a check that was already let in. The check's own guard counted one search, so this one takes
 * a credit from the same daily allowance as the check, shared or paid, and from the month's.
 */
export async function reserveSecondSearch(takeFromDay: () => Promise<Pick<AnalysisRateLimit, "allowed" | "configured">> = sharedDay) {
  const day = await takeFromDay();
  if (!day.configured) return "unavailable" as const;
  return day.allowed ? reserveMonthlyCredit() : "used-up" as const;
}

/** The chat answers without a web search, so it has its own limits and takes nothing from the checks. */
export async function rateLimitChatRequest(request: Request) {
  const perClient = await rateLimitRequest(request, "chat");
  if (!perClient.configured || !perClient.allowed) return perClient;
  return rateLimitRequest(request, "chat-global", "daily-chat-budget");
}

export async function rateLimitTelegramChat(identifier: string) {
  const request = new Request("https://telegram.invalid");
  const perUser = await rateLimitRequest(request, "chat", `telegram:${identifier}`);
  if (!perUser.configured || !perUser.allowed) return perUser;
  return rateLimitRequest(request, "chat-global", "daily-chat-budget");
}

// The identity comes only from a verified Telegram webhook, never a client header.
export function rateLimitTelegramRequest(identifier: string) {
  return rateLimitRequest(new Request("https://telegram.invalid"), "telegram", identifier);
}

function rateLimitTelegramSearch(identifier: string) {
  return rateLimitRequest(new Request("https://telegram.invalid"), "internet", `telegram:${identifier}`);
}

export async function rateLimitTelegramInternet(identifier: string) {
  const perUser = await rateLimitTelegramSearch(identifier);
  if (!perUser.configured || !perUser.allowed) return perUser;
  return rateLimitRequest(new Request("https://telegram.invalid"), "internet-global", "daily-provider-budget");
}

/**
 * Invoices have budgets of their own; payments never consume the AI/search allowance. Every way to ask for one has a
 * separate day, so that visitors without a sign-in cannot use up the day of signed-in buyers or of the bot. Where the
 * Telegram account is known, it gets only a part of that day. Besides, every visitor has a day of their own, which only
 * spares the database: the support page counts it here, an account that buys a plan does in account-limits.ts, and the bot
 * with its messages. Counting stops at the first refusal, so a refused request takes nothing from the counters after it. A
 * request that passed stays counted, even if no invoice comes of it.
 */
async function rateLimitInvoice(
  way: "site" | "plans" | "bot",
  request: Request,
  { client, account }: { client?: string; account?: string | null } = {},
) {
  const refused = way === "site" ? await refusedToday("invoice-site", identifierFor(request)) : null;
  if (refused) return refused;
  const perClient = await rateLimitRequest(request, "support", client);
  if (!perClient.configured || !perClient.allowed) return perClient;
  if (way !== "site") {
    const perAccount = await rateLimitRequest(request, "support-account", `${way}:${account}`);
    if (!perAccount.configured || !perAccount.allowed) return perAccount;
  }
  return rateLimitRequest(request, "support-global", `daily-invoice-budget:${way}`);
}

/** The support page, where nobody has to sign in. */
export const rateLimitSupportRequest = (request: Request) => rateLimitInvoice("site", request);

/** Buying a plan. The account is the one of the signed session cookie; the counter's key holds only its keyed hash. */
export const rateLimitPlanRequest = (request: Request, telegramUserId: number) =>
  rateLimitInvoice("plans", request, { account: identifierFor(request, `telegram:${telegramUserId}`) });

export const rateLimitTelegramSupport = (identifier: string) =>
  rateLimitInvoice("bot", new Request("https://telegram.invalid"), { client: `telegram:${identifier}`, account: identifier });

export function rateLimitHeaders(result: AnalysisRateLimit) {
  const headers: Record<string, string> = {
    "RateLimit-Limit": String(result.limit),
    "RateLimit-Remaining": String(result.remaining),
  };
  if (result.reset > 0) {
    headers["RateLimit-Reset"] = String(Math.ceil(result.reset / 1_000));
  }
  return headers;
}
