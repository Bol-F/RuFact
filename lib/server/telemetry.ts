import { Redis } from "@upstash/redis";

import { redisCredentials } from "./rate-limit.ts";

/**
 * Text-free operational counters. Only a stage name, an outcome label from a
 * fixed list and a duration bucket are stored: never user text, queries,
 * quotes, URLs, tokens or addresses. Writes are best effort and must never
 * change or delay an answer, so callers do not await them.
 */
export type TelemetryStage = "search" | "gemini" | "second-judge";

const OUTCOME = /^[a-z][a-z0-9-]{0,31}$/u;
const WRITE_TIMEOUT_MS = 1_500;
const KEEP_SECONDS = 35 * 24 * 3600;
const BUCKETS_MS = [3_000, 6_000, 10_000, 15_000, 20_000, 25_000] as const;

export function durationBucket(ms: number) {
  const value = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const upper = BUCKETS_MS.find((limit) => value < limit);
  return upper ? `lt${upper / 1_000}s` : "gte25s";
}

export function telemetryFields(stage: TelemetryStage, outcome: string, ms: number) {
  const label = OUTCOME.test(outcome) ? outcome : "other";
  const duration = Math.round(Number.isFinite(ms) ? Math.max(0, ms) : 0);
  return {
    increments: {
      [`${stage}:${label}:n`]: 1,
      [`${stage}:${label}:ms`]: duration,
      [`${stage}:${label}:${durationBucket(duration)}`]: 1,
    },
  };
}

export type TelemetrySink = (stage: TelemetryStage, outcome: string, ms: number) => void;

let client: Redis | null | undefined;

function redis() {
  if (client !== undefined) return client;
  const credentials = redisCredentials();
  client = credentials
    ? new Redis({ ...credentials, retry: false, signal: () => AbortSignal.timeout(WRITE_TIMEOUT_MS) })
    : null;
  return client;
}

/** Fire and forget. Never throws, never blocks. */
export const recordTelemetry: TelemetrySink = (stage, outcome, ms) => {
  try {
    const target = redis();
    if (!target) return;
    const day = new Date().toISOString().slice(0, 10);
    const key = `${process.env.RATE_LIMIT_NAMESPACE?.trim().replace(/[^a-zA-Z0-9_-]/gu, "-").slice(0, 48) || "rufact"}:telemetry:${day}`;
    const pipeline = target.pipeline();
    for (const [field, amount] of Object.entries(telemetryFields(stage, outcome, ms).increments)) {
      pipeline.hincrby(key, field, amount);
    }
    pipeline.expire(key, KEEP_SECONDS);
    void pipeline.exec().catch(() => undefined);
  } catch {
    // Counters are optional.
  }
};
