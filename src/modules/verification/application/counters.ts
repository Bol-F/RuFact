// The names and fields of the counters. Storing them is the job of `infrastructure/telemetry.ts`.

/**
 * Text-free operational counters. Only a stage name, an outcome label from a
 * fixed list and a duration bucket are stored: never user text, queries,
 * quotes, URLs, tokens or addresses. Writes are best effort and must never
 * change or delay an answer, so callers do not await them.
 */
export type TelemetryStage = "search" | "official" | "gemini" | "second-judge" | "second-search" | "check";

/** Counters of an amount instead of a duration: credits and tokens spent, answers refused by the parser, coverage. */
export type TelemetryAmount = "credits" | "tokens-in" | "tokens-out" | "refused" | "coverage";

const OUTCOME = /^[a-z][a-z0-9-]{0,31}$/u;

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
export type AmountSink = (counter: TelemetryAmount, label: string, amount: number) => void;

export function amountFields(counter: TelemetryAmount, label: string, amount: number): Record<string, number> {
  const value = Math.round(Number.isFinite(amount) ? Math.max(0, amount) : 0);
  return value ? { [`${counter}:${OUTCOME.test(label) ? label : "other"}:n`]: value } : {};
}

/** "uz-cyrl" and "uz-latn" are counted apart: they fail in different ways. */
export function languageLabel(language: string, text: string) {
  if (language !== "uz") return ["ru", "en"].includes(language) ? language : "unknown";
  const cyrillic = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  return cyrillic * 2 > (text.match(/\p{L}/gu)?.length ?? 0) ? "uz-cyrl" : "uz-latn";
}
