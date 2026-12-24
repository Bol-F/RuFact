/**
 * Splits the checked text into plain runs and runs that belong to a claim, so
 * the result can mark each claim where it stands in the user's own words.
 *
 * The server keeps only claims whose quote is a literal passage of the
 * submitted text (see domain/claim-text.ts), so a literal search finds almost all
 * of them. A whitespace-tolerant search covers line-break and NFC differences.
 *
 * Claims never overlap in the marked text. Where two quotes share words, the
 * more serious state wins the passage (a contradiction is never drawn under a
 * "supported" line), and among equal states the longer quote wins, so a short
 * nested claim cannot block the sentence around it. A claim that loses is not
 * marked, and the claim list says so; its words still count as checked.
 */

export interface ProofClaimInput {
  id: string;
  quote: string;
  /** Claim state; decides which claim keeps a passage two quotes share. */
  assessment?: string;
}

export type ProofSegment =
  /** `checked` is set on words that belong to a claim which could not be marked. */
  | { type: "text"; text: string; start: number; checked?: true }
  | { type: "claim"; text: string; start: number; claimId: string };

export interface ProofLayout {
  segments: ProofSegment[];
  /** Ids of claims that are marked in the text. */
  located: ReadonlySet<string>;
}

interface Span { start: number; end: number; claimId: string }

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/gu;

function overlaps(spans: readonly Span[], start: number, end: number) {
  return spans.some(span => start < span.end && end > span.start);
}

function literalSpan(text: string, quote: string, placed: readonly Span[]) {
  for (let from = 0; from <= text.length;) {
    const start = text.indexOf(quote, from);
    if (start < 0) return null;
    const end = start + quote.length;
    if (!overlaps(placed, start, end)) return { start, end };
    from = start + 1;
  }
  return null;
}

/** Same words in the same order; any run of whitespace matches any other. */
function flexibleSpan(text: string, quote: string, placed: readonly Span[]) {
  const words = quote.trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return null;
  const pattern = new RegExp(words.map(word => word.replace(REGEX_SPECIAL, "\\$&")).join("\\s+"), "gu");
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    const end = start + match[0].length;
    if (!overlaps(placed, start, end)) return { start, end };
  }
  return null;
}

function findSpan(text: string, quote: string, placed: readonly Span[]) {
  const trimmed = quote.trim();
  if (!trimmed) return null;
  const variants = [...new Set([trimmed, trimmed.normalize("NFC"), trimmed.normalize("NFD")])];
  for (const variant of variants) {
    const span = literalSpan(text, variant, placed);
    if (span) return span;
  }
  for (const variant of variants) {
    const span = flexibleSpan(text, variant, placed);
    if (span) return span;
  }
  return null;
}

const SEVERITY: Readonly<Record<string, number>> = {
  CONTRADICTED: 0, MIXED: 1, UNVERIFIED: 2, SUPPORTED: 3, NOT_APPLICABLE: 4,
};

function severity(claim: ProofClaimInput) {
  return claim.assessment === undefined ? 5 : SEVERITY[claim.assessment] ?? 5;
}

export function layoutProofText(text: string, claims: readonly ProofClaimInput[]): ProofLayout {
  const order = claims
    .map((claim, index) => ({ claim, index, length: claim.quote.trim().length }))
    .sort((a, b) => severity(a.claim) - severity(b.claim) || b.length - a.length || a.index - b.index);
  const placed: Span[] = [];
  const checked: { start: number; end: number }[] = [];
  for (const { claim } of order) {
    const span = findSpan(text, claim.quote, placed);
    if (span) {
      placed.push({ ...span, claimId: claim.id });
      continue;
    }
    // Not marked, but these words were checked: never grey them out.
    const anywhere = findSpan(text, claim.quote, []);
    if (anywhere) checked.push(anywhere);
  }
  placed.sort((a, b) => a.start - b.start);
  checked.sort((a, b) => a.start - b.start);

  const segments: ProofSegment[] = [];
  const pushText = (from: number, to: number) => {
    let cursor = from;
    for (const range of checked) {
      const start = Math.max(range.start, cursor);
      const end = Math.min(range.end, to);
      if (end <= start) continue;
      if (start > cursor) segments.push({ type: "text", text: text.slice(cursor, start), start: cursor });
      segments.push({ type: "text", text: text.slice(start, end), start, checked: true });
      cursor = end;
    }
    if (cursor < to) segments.push({ type: "text", text: text.slice(cursor, to), start: cursor });
  };
  let cursor = 0;
  for (const span of placed) {
    if (span.start > cursor) pushText(cursor, span.start);
    segments.push({ type: "claim", text: text.slice(span.start, span.end), start: span.start, claimId: span.claimId });
    cursor = span.end;
  }
  if (cursor < text.length) pushText(cursor, text.length);
  return { segments, located: new Set(placed.map(span => span.claimId)) };
}

/**
 * True when a plain run holds words that no claim covers, not just spaces and
 * punctuation between claims.
 */
export function hasUncheckedWords(segment: ProofSegment) {
  return segment.type === "text" && !segment.checked && /[\p{L}\p{N}]/u.test(segment.text);
}
