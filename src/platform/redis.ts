import { createHash } from "node:crypto";
import { Redis } from "@upstash/redis";
import { redisCredentials } from "../../lib/server/rate-limit.ts";

const REQUEST_TIMEOUT_MS = 2_500;
let client: Redis | undefined;

/** The database connection that accounts, plans, payments and the bot share, or null when none is configured. */
export function sharedRedis(): Redis | null {
  const credentials = redisCredentials();
  if (!credentials) return null;
  client ??= new Redis({ ...credentials, retry: false, signal: () => AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return client;
}

/** First part of every stored key. Changing how it is built would orphan plans, histories and payment records. */
export function keyNamespace(env: Record<string, string | undefined> = process.env): string {
  return env.RATE_LIMIT_NAMESPACE?.trim().replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 48) || "rufact";
}

/** Key prefix for data that belongs to one bot. The identity is hashed, so no key ever shows it. */
export function identityKeyPrefix(area: "plans" | "support" | "telegram", identity: string, env?: Record<string, string | undefined>): string {
  return `${keyNamespace(env)}:${area}:${createHash("sha256").update(identity).digest("hex").slice(0, 16)}:`;
}
