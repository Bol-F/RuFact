import type { ClaimResultV5, Headline, ReasonCode, VerificationResultV5 } from "./contract.ts";
import { isFiller } from "./fillers.ts";
import { segmentText } from "./segment.ts";
import type { PreparedText } from "./text-prep.ts";

type Coverage = VerificationResultV5["coverage"];
type Summary = VerificationResultV5["headline"];

// Text coverage and checking status are distinct: a provider can check a claim and find no proof.
export function coverageOf(prepared: PreparedText, claims: ClaimResultV5[], omitted = 0, quotesRejected = 0): Coverage {
  const mask = new Uint8Array(prepared.original.length);
  for (const claim of claims) {
    const { start, end } = claim.span;
    const checked = claim.status === "CHECKED" && !!claim.verdict && claim.kind === "FACTUAL";
    // Only locally classified, unqualified opinions may account for prose without factual checks.
    const opinion = claim.kind === "OPINION" && claim.status === "OPINION" && claim.verdict === null &&
      !/[\p{N}«»“”"?%]|https?:|t\.me\//iu.test(claim.quote);
    if ((checked || opinion) &&
        start >= 0 && start < end && end <= mask.length && prepared.original.slice(start, end) === claim.quote) {
      mask.fill(1, start, end);
    }
  }
  for (const part of segmentText(prepared.text).segments) {
    if (isFiller(prepared.text.slice(part.start, part.end))) {
      mask.fill(1, prepared.starts[part.start], prepared.ends[part.end - 1]);
    }
  }
  let letters = 0, uncoveredLetters = 0;
  for (const m of prepared.text.matchAll(/[\p{L}\p{N}]/gu)) {
    letters++;
    if (!mask[prepared.starts[m.index]]) uncoveredLetters++;
  }
  const facts = claims.filter(c => c.kind === "FACTUAL");
  const checked = facts.filter(c => c.status === "CHECKED" && c.verdict !== null).length;
  const unavailable = facts.filter(c => c.status === "UNAVAILABLE").length;
  return {
    complete: omitted === 0 && uncoveredLetters === 0 && checked === facts.length && quotesRejected === 0,
    letters, uncoveredLetters, claimsExtracted: facts.length + omitted, claimsChecked: checked,
    claimsNotChecked: facts.length - checked - unavailable + omitted, claimsUnavailable: unavailable,
    claimsOmitted: omitted, quotesRejected,
  };
}

export function headlineFor(claims: ClaimResultV5[], coverage: Coverage): Summary {
  const facts = claims.filter(c => c.kind === "FACTUAL");
  const checked = facts.filter(c => c.status === "CHECKED" && c.verdict !== null);
  const verdicts = new Set(checked.map(c => c.verdict));
  const complete = coverage.complete && !coverage.uncoveredLetters && !coverage.claimsOmitted &&
    !coverage.claimsNotChecked && !coverage.claimsUnavailable && !coverage.quotesRejected &&
    coverage.claimsChecked === facts.length && coverage.claimsExtracted === facts.length && checked.length === facts.length;
  const reasons = new Set<ReasonCode>();
  if (coverage.uncoveredLetters || coverage.claimsOmitted || coverage.quotesRejected) reasons.add("uncovered-text");
  if (coverage.claimsUnavailable) reasons.add("some-checks-unavailable");
  if (coverage.claimsOmitted) reasons.add("budget");
  if (claims.some(c => c.kind === "OPINION")) reasons.add("contains-opinions");
  if (!facts.length) reasons.add("no-checkable-claims");
  for (const c of claims) {
    if (c.scope === "statement-made") reasons.add("statement-made-only");
    for (const reason of c.reasons) {
      if (["budget", "deadline", "cancelled", "amendments-not-checked", "as-of-reference-date"].includes(reason)) reasons.add(reason);
    }
  }
  let value: Headline = "UNVERIFIED";
  if (facts.length && facts.every(c => c.status === "UNAVAILABLE")) value = "UNAVAILABLE";
  else if (!facts.length && complete && claims.some(c => c.status === "OPINION")) value = "OPINION_ONLY";
  else if (verdicts.has("CONTRADICTED")) value = "CONTAINS_FALSE";
  else if (verdicts.has("PARTIALLY_TRUE")) value = "CONTAINS_INACCURACY";
  else if (verdicts.has("MISLEADING")) value = "MISLEADING";
  else if (verdicts.has("CONFLICTING")) value = "CONFLICTING";
  else if (verdicts.has("OUTDATED")) value = "OUTDATED";
  else if (complete && facts.length && facts.every(c => c.verdict === "SUPPORTED" && c.scope === "claim")) {
    value = reasons.has("contains-opinions") ? "PARTLY_VERIFIED" : "SUPPORTED";
  }
  return { value, scope: complete ? "complete" : "partial", reasons: [...reasons] };
}

export function coverageLine(c: Coverage, language: "uz" | "uz-cyrl" | "en" | "ru") {
  const { claimsChecked: n, claimsExtracted: m, claimsUnavailable: u, claimsNotChecked: left } = c;
  switch (language) {
    case "uz": return m + " ta daʼvodan " + n + " tasi tekshirildi. Tekshirilmagan — " + left + ". Xizmat ishlamadi — " + u + ".";
    case "uz-cyrl": return m + " та даъводан " + n + " таси текширилди. Текширилмаган — " + left + ". Хизмат ишламади — " + u + ".";
    case "en": return n + " of " + m + " claims checked. " + left + " unchecked. " + u + " unavailable.";
    case "ru": return "Проверено " + n + " из " + m + ". Без проверки — " + left + ". Сервис недоступен — " + u + ".";
  }
}
