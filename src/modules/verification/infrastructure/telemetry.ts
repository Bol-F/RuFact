// Stores the counters of `application/counters.ts` in Redis, one hash for each day.
import { Redis } from "@upstash/redis";

import { redisCredentials } from "#src/platform/rate-limit.ts";
import { amountFields, telemetryFields, type AmountSink, type TelemetrySink } from "../application/counters.ts";

const WRITE_TIMEOUT_MS = 1_500;
const KEEP_SECONDS = 35 * 24 * 3600;
let client: Redis | null | undefined;

function redis() {
  if (client !== undefined) return client;
  const credentials = redisCredentials();
  client = credentials
    ? new Redis({ ...credentials, retry: false, signal: () => AbortSignal.timeout(WRITE_TIMEOUT_MS) })
    : null;
  return client;
}

async function write(increments: Record<string, number>) {
  try {
    const target = redis();
    if (!target || !Object.keys(increments).length) return;
    const day = new Date().toISOString().slice(0, 10);
    const key = `${process.env.RATE_LIMIT_NAMESPACE?.trim().replace(/[^a-zA-Z0-9_-]/gu, "-").slice(0, 48) || "rufact"}:telemetry:${day}`;
    const pipeline = target.pipeline();
    for (const [field, amount] of Object.entries(increments)) {
      pipeline.hincrby(key, field, amount);
    }
    pipeline.expire(key, KEEP_SECONDS);
    await pipeline.exec();
  } catch {
    // Counters are optional.
  }
}

/** Fire and forget. Never throws, never blocks. */
export const recordTelemetry: TelemetrySink = (stage, outcome, ms) => { void write(telemetryFields(stage, outcome, ms).increments); };

/**
 * The counters of one check, kept in memory and written together by `flush`. The caller runs `flush` after the answer
 * is sent (`after` from next/server): a write that nobody waits for is lost when the function is frozen.
 */
export function telemetryBatch(save: (increments: Record<string, number>) => Promise<void> = write) {
  let increments: Record<string, number> = {};
  const add = (fields: Record<string, number>) => {
    for (const [field, value] of Object.entries(fields)) increments[field] = (increments[field] ?? 0) + value;
  };
  const record: TelemetrySink = (stage, outcome, ms) => add(telemetryFields(stage, outcome, ms).increments);
  const count: AmountSink = (counter, label, value) => add(amountFields(counter, label, value));
  return {
    record, count,
    async flush() {
      const ready = increments;
      increments = {};
      await save(ready).catch(() => undefined);
    },
  };
}
