import type { GeminiClaim, GeminiClaimEvidence, GeminiReviewLabel, GeminiSource } from "./source-review.ts";
import { restoreClaimQuote } from "./claim-text.ts";

export const MAX_CLAIM_EVIDENCE = 2;
export const MAX_EVIDENCE_QUOTE_LENGTH = 360;
export const MAX_CORRECTION_LENGTH = 320;

export function safeSourceHref(source: GeminiSource): string | null {
  try {
    if (source.url.length > 2_048) return null;
    const url = new URL(source.url);
    return url.protocol === "https:" && !url.username && !url.password ? source.url : null;
  } catch { return null; }
}

// The model is told to copy one passage and now and then joins two with "[...]". Each part is a passage.
const JOINED = /\[\s{0,3}(?:\.{3}|…)\s{0,3}\]|\(\s{0,3}(?:\.{3}|…)\s{0,3}\)/u;

/** Provenance validation, not a proof that a passage logically entails a claim. */
export function readClaimEvidence(
  value: unknown,
  sources: readonly (GeminiSource & { content?: string })[],
  // The server reading a model's answer: a passage that is not in its source is left out, and the
  // passages that are there are kept. The browser never passes this: what it receives must be exact.
  skipUnusable = false,
): GeminiClaimEvidence[] | null {
  if (!Array.isArray(value) || value.length > MAX_CLAIM_EVIDENCE) return null;
  const indexed = new Map(sources.map(source => [source.id, source]));
  const result: GeminiClaimEvidence[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const keys = Object.keys(item);
    if (keys.length !== 2 || !keys.every(key => key === "sourceId" || key === "quote") ||
      typeof item.sourceId !== "string" || typeof item.quote !== "string") return null;
    const source = indexed.get(item.sourceId);
    const restored = (text: string) => source?.content === undefined ? text.trim() : restoreClaimQuote(text, source.content);
    // The search joins separate passages of a page with the same mark, so a "quotation" with it inside can be found in
    // the source word for word and still put two distant sentences together. It is never one passage.
    const joined = source?.content !== undefined && JOINED.test(item.quote);
    let quotes: (string | null)[] = [joined ? null : restored(item.quote)];
    if (skipUnusable && joined && item.quote.length <= MAX_EVIDENCE_QUOTE_LENGTH * 2) {
      // Every part has to be a passage of that source in its own right. One part alone may state nothing.
      const parts = (item.quote as string).split(JOINED).filter(part => part.trim()).map(restored);
      if (parts.length > 0 && parts.every(part => part !== null && part.length >= 10 && part.length <= MAX_EVIDENCE_QUOTE_LENGTH)) quotes = parts;
    }
    for (const quote of quotes) {
      const identity = `${item.sourceId}\n${quote}`;
      if (!source || !safeSourceHref(source) || quote === null || quote.length < 10 ||
        quote.length > MAX_EVIDENCE_QUOTE_LENGTH || seen.has(identity) ||
        !item.quote.trim()) {
        if (skipUnusable) continue;
        return null;
      }
      if (result.length === MAX_CLAIM_EVIDENCE) break;
      seen.add(identity);
      result.push({ sourceId: item.sourceId, quote });
    }
  }
  return result;
}

export function resolveClaimEvidence(
  evidence: readonly GeminiClaimEvidence[] | undefined,
  sources: readonly GeminiSource[],
) {
  const indexed = new Map(sources.map(source => [source.id, source]));
  return (readClaimEvidence(evidence ?? [], sources) ?? []).map(item => ({
    ...item, source: indexed.get(item.sourceId)!,
  }));
}

/** A contradiction prevents an all-supported result; opinions are not factual proof. */
export function deriveClaimLabel(claims: readonly GeminiClaim[], coverage?: "complete" | "partial"): GeminiReviewLabel {
  const factual = claims.filter(claim => claim.kind === "FACTUAL");
  if (factual.some(claim => claim.assessment === "CONTRADICTED")) return "FAKE";
  return coverage !== "partial" && factual.length > 0 && factual.every(claim => claim.assessment === "SUPPORTED") ? "REAL" : "UNSURE";
}
