// Read-only: prints text-free check counters from Redis. Usage:
//   node --env-file=.env.local scripts/read-telemetry.mjs [days=7]
import { Redis } from "@upstash/redis";

const url = (process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL)?.trim();
const token = (process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN)?.trim();
if (!url || !token) {
  console.error("Redis credentials are not set.");
  process.exit(1);
}
const days = Math.min(35, Math.max(1, Number.parseInt(process.argv[2] ?? "7", 10) || 7));
const namespace = process.env.RATE_LIMIT_NAMESPACE?.trim().replace(/[^a-zA-Z0-9_-]/gu, "-").slice(0, 48) || "rufact";
const redis = new Redis({ url, token });
const totals = new Map();
for (let i = 0; i < days; i += 1) {
  const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
  const row = await redis.hgetall(`${namespace}:telemetry:${day}`);
  for (const [field, value] of Object.entries(row ?? {})) totals.set(field, (totals.get(field) ?? 0) + Number(value));
}
const stages = new Map();
for (const [field, value] of totals) {
  const [stage, outcome, metric] = field.split(":");
  const key = `${stage}:${outcome}`;
  const entry = stages.get(key) ?? { n: 0, ms: 0, buckets: {} };
  if (metric === "n") entry.n = value;
  else if (metric === "ms") entry.ms = value;
  else entry.buckets[metric] = value;
  stages.set(key, entry);
}
const all = new Map();
for (const [key, e] of stages) all.set(key.split(":")[0], (all.get(key.split(":")[0]) ?? 0) + e.n);
// These count an amount (credits, tokens, refused answers), so a mean duration would say nothing.
const AMOUNTS = new Set(["credits", "tokens-in", "tokens-out", "refused", "coverage"]);
console.log(`last ${days} day(s)`);
for (const [key, e] of [...stages].sort()) {
  const share = ((e.n / all.get(key.split(":")[0])) * 100).toFixed(1);
  if (AMOUNTS.has(key.split(":")[0])) { console.log(`${key.padEnd(28)} total=${e.n} share=${share}%`); continue; }
  console.log(`${key.padEnd(28)} n=${String(e.n).padStart(5)} share=${share}% mean=${e.n ? Math.round(e.ms / e.n) : 0}ms`, JSON.stringify(e.buckets));
}
