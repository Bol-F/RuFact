import { safeSourceHref } from "../claim-evidence.ts";
import {
  CLAIM_KINDS, CLAIM_NOTE_REASONS, CLAIM_STATUSES, CLAIM_TYPES, CLAIM_VERDICTS, isReasonCode, MAX_CLAIMS, MAX_EVIDENCE_PER_CLAIM,
  MAX_QUERIES, MAX_SOURCES, SEARCH_ROUNDS, STANDINGS, VERIFY_CONTRACT_VERSION, type ClaimEvidenceV5,
  type ClaimResultV5, type SourceV5, type VerificationResultV5,
} from "./contract.ts";
import { coverageOf, headlineFor } from "./coverage.ts";
import { REGISTRY_ANCHORS } from "./registry/anchors.ts";
import { parseSourceUrl } from "./registry/resolve.ts";
import { calendarDate } from "./temporal.ts";
import { prepareText } from "./text-prep.ts";

const validLanguage = (value: string) => ["uz", "ru", "en", "unknown"].includes(value);
const count = (value: number) => Number.isSafeInteger(value) && value >= 0;
const nonempty = (value: string) => typeof value === "string" && value.trim().length > 0;
const invalid = (): never => { throw new Error("Invalid verification response"); };

function validateSource(s: SourceV5) {
  const url = parseSourceUrl(s.url);
  if (!url || !safeSourceHref(s) || new URL(s.url).hostname !== s.displayHost ||
      !nonempty(s.id) || s.id.length > 64 || typeof s.title !== "string" || s.title.length > 500 ||
      !STANDINGS.includes(s.standing) || (s.group !== null && !nonempty(s.group)) ||
      (s.registryId !== null && !nonempty(s.registryId)) ||
      !["tavily", "cbu", "telegram-forward", "reviewed-snapshot"].includes(s.origin)) return invalid();
  // The full registry stays server-side. Pinned IDs and their hosts must still agree on the wire.
  const anchor = REGISTRY_ANCHORS.find(a => a.registryId === s.registryId ||
    (a.host === url.host && a.standing === "primary"));
  if ((anchor && (anchor.host !== url.host || anchor.registryId !== s.registryId)) ||
      (s.origin === "cbu" && s.registryId !== "uz.cbu")) invalid();
}

// A decisive primary citation or two independent event sources must survive projection.
// The server's origin clusters can merge publishers, never split a common one.
export function sufficient(c: ClaimResultV5, evidence: ClaimEvidenceV5[], sources: Map<string, SourceV5>) {
  if (evidence.some(e => e.standing === "primary")) return true;
  if (c.claimType !== "event") return false;
  return evidence.some((a, i) => evidence.slice(i + 1).some(b => {
    const x = sources.get(a.sourceId)!, y = sources.get(b.sourceId)!;
    return !!a.group && !!b.group && a.group !== b.group && x.registryId !== y.registryId &&
      x.displayHost.replace(/^www\./u, "") !== y.displayHost.replace(/^www\./u, "") && x.group !== y.group;
  }));
}

function validateEvidence(c: ClaimResultV5, sources: Map<string, SourceV5>) {
  if (!Array.isArray(c.evidence) || c.evidence.length > MAX_EVIDENCE_PER_CLAIM) invalid();
  const decisivelyRated = ["SUPPORTED", "CONTRADICTED", "PARTIALLY_TRUE"].includes(c.verdict ?? "");
  const expected = c.verdict === "SUPPORTED" ? "supports" : "refutes";
  for (const e of c.evidence) {
    const s = sources.get(e.sourceId);
    if (!s || s.standing !== e.standing || !nonempty(e.quote) || e.quote.length > 5000 ||
        !nonempty(e.displayQuote) || prepareText(e.quote).text !== e.displayQuote ||
        !["quote", "data"].includes(e.kind) || !["supports", "refutes", "context"].includes(e.stance) ||
        !["page", "api", "snippet"].includes(e.provenance) || (e.group !== null && !nonempty(e.group)) ||
        (e.provenance === "api") !== (s.origin === "cbu")) return invalid();
    if (e.stance === "context" || !decisivelyRated) continue;
    if (e.stance !== expected || !s.registryId || e.provenance === "snippet" ||
        (expected === "supports" ? e.mismatch !== null : !["date", "number", "polarity"].includes(e.mismatch ?? "")) ||
        !["primary", "official", "secondary"].includes(e.standing) ||
        (c.route === "cbu") !== (s.origin === "cbu") || (c.route === "facts") !== (s.origin === "reviewed-snapshot") ||
        (c.attributedTo && e.standing === "primary" && c.attributedTo !== s.registryId)) invalid();
  }
  if (!decisivelyRated) return;
  if (c.route === "none" || ((c.route === "cbu" || c.route === "facts") ? c.basis !== "deterministic" : c.basis !== "evidence") ||
      c.reasons.some(r => !CLAIM_NOTE_REASONS.some(note => r === note) && r !== "statement-made-only") ||
      !sufficient(c, c.evidence.filter(e => e.stance === expected), sources)) invalid();
}

// Check all fields used for presentation before sorting, copying evidence, or counting claims.
// Do not trust a matching headline unless its coverage can be reproduced from the submitted text.
export function validateProjection(v: VerificationResultV5, text: string) {
  const prepared = prepareText(text.trim());
  if (v.contract !== VERIFY_CONTRACT_VERSION || !validLanguage(v.input?.language) ||
      !["latin1995", "latin2026", "cyrillic", "mixed", "other"].includes(v.input.script) ||
      v.input.length !== prepared.original.length || v.input.hiddenChars !== prepared.hiddenChars ||
      !calendarDate(v.referenceDate) || !["site", "telegram-forward"].includes(v.referenceSource) ||
      !Array.isArray(v.claims) || v.claims.length > MAX_CLAIMS ||
      !Array.isArray(v.sources) || v.sources.length > MAX_SOURCES ||
      !Array.isArray(v.queries) || v.queries.length > MAX_QUERIES ||
      !count(v.coverage?.claimsOmitted) || !count(v.coverage.quotesRejected)) invalid();
  const sources = new Map<string, SourceV5>();
  for (const s of v.sources) {
    validateSource(s);
    if (sources.has(s.id)) invalid();
    sources.set(s.id, s);
  }
  let lastEnd = 0;
  for (const [index, c] of v.claims.entries()) {
    const { start, end } = c.span;
    if (c.id !== "c" + (index + 1) || !count(start) || !count(end) || start < lastEnd ||
        start >= end || end > prepared.original.length || prepared.original.slice(start, end) !== c.quote ||
        !nonempty(c.displayQuote) || prepareText(c.quote).text !== c.displayQuote ||
        !CLAIM_STATUSES.includes(c.status) || !CLAIM_KINDS.includes(c.kind) || !CLAIM_TYPES.includes(c.claimType) ||
        !["claim", "statement-made"].includes(c.scope) || !validLanguage(c.language) ||
        !["search", "decree", "facts", "cbu", "none"].includes(c.route) ||
        !Array.isArray(c.reasons) || !c.reasons.every(isReasonCode) ||
        (c.kind !== "FACTUAL") !== (c.status === "OPINION") ||
        (c.status === "CHECKED" ? !c.verdict || !CLAIM_VERDICTS.includes(c.verdict) : c.verdict !== null) ||
        (c.asOf !== null && !calendarDate(c.asOf)) ||
        (c.authenticity !== undefined && !["primary", "not-found", "denied", "secondary-only"].includes(c.authenticity))) invalid();
    lastEnd = end;
    validateEvidence(c, sources);
    if (c.authenticity === "primary" && v.referenceSource === "site" &&
        !c.evidence.some(e => e.stance === "supports" && e.standing === "primary" && e.provenance === "page")) invalid();
  }
  for (const q of v.queries) {
    if (!v.claims.some(c => q.claimId === c.id) || !nonempty(q.text) || q.text.length > 600 ||
        !SEARCH_ROUNDS.includes(q.round) || !["restrict", "prefer", "none"].includes(q.mode)) invalid();
  }
  const coverage = coverageOf(prepared, v.claims, v.coverage.claimsOmitted, v.coverage.quotesRejected);
  const headline = headlineFor(v.claims, coverage);
  if (v.pipeline?.partial !== !coverage.complete || headline.value !== v.headline?.value ||
      headline.scope !== v.headline.scope || !Array.isArray(v.headline.reasons) || !v.headline.reasons.every(isReasonCode) ||
      Object.entries(coverage).some(([key, value]) => v.coverage[key as keyof typeof coverage] !== value)) invalid();
  return { sources, coverage, headline };
}
