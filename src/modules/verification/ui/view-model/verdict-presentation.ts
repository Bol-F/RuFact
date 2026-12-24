import type { AnalysisResponse, EvidenceSpan } from "../../client/analyze-text.ts";
import type { GeminiUnavailableReason } from "../../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { getPublicVerdict } from "../../client/analyze-text.ts";
import { unavailableReasonCopy, verdictCopy } from "../../copy/verdict-copy.ts";

export type VerdictTone = "contradicted" | "supported" | "mixed" | "neutral";

export interface VerdictPresentation {
  basis: ReturnType<typeof getPublicVerdict>["basis"];
  /** Internal label kept for tests and analytics attributes; never shown as text. */
  label: ReturnType<typeof getPublicVerdict>["label"];
  headline: string;
  description: string;
  basisLabel: string;
  tone: VerdictTone;
  /** A technical failure of a requested source check, as opposed to genuine uncertainty. */
  failure: GeminiUnavailableReason | null;
  /** Why no source conclusion exists, when the server reported a reason. */
  reason: GeminiUnavailableReason | null;
}

const FAILURE_REASONS: ReadonlySet<GeminiUnavailableReason> = new Set([
  "timeout", "upstream-error", "rate-limited", "search-error", "search-rate-limited", "invalid-response",
]);

/**
 * One plain-language summary of a result, shared by the result card, the
 * exported report and the feedback form. It never exposes REAL/FAKE/UNSURE
 * or a statistical percentage as user-facing text.
 */
export function describeVerdict(result: AnalysisResponse, locale: AppLocale): VerdictPresentation {
  const verdict = getPublicVerdict(result);
  const text = verdictCopy[locale];
  const reasons = unavailableReasonCopy[locale];
  const review = result.geminiReview;
  const reason = review?.status === "unavailable" ? review.reason : null;
  const base = { basis: verdict.basis, label: verdict.label, failure: null, reason };

  if (verdict.basis === "calculation") {
    const correct = verdict.label === "REAL";
    return { ...base, headline: correct ? text.calculationCorrect : text.calculationIncorrect,
      description: text.calculationNote, basisLabel: text.calculation, tone: correct ? "supported" : "contradicted" };
  }

  if (verdict.basis === "sources" && review?.status === "complete") {
    const sources = { ...base, basisLabel: text.basisSources };
    const factual = review.claims.filter(claim => claim.kind === "FACTUAL");
    const count = (assessment: string) => factual.filter(claim => claim.assessment === assessment).length;
    const partial = review.coverage === "partial";
    if (verdict.label === "FAKE") {
      const contradicted = count("CONTRADICTED");
      const headline = factual.length <= 1 ? text.claimContradicted
        : contradicted === 1 ? text.oneClaimContradicted : text.claimsContradicted;
      return { ...sources, headline, tone: "contradicted",
        description: partial ? `${text.sourcesNote} ${text.partialScopeNote}` : text.sourcesNote };
    }
    if (verdict.label === "REAL") {
      return { ...sources, headline: factual.length <= 1 ? text.claimSupported : text.claimsSupported,
        description: text.sourcesNote, tone: "supported" };
    }
    // No overall conclusion: say why, in the same terms as the claim list below.
    if (!factual.length) {
      const opinions = review.claims.some(claim => claim.kind === "OPINION");
      return { ...sources, tone: "neutral", headline: opinions ? text.opinionsOnly : text.noClaims,
        description: opinions ? text.opinionsOnlyNote : text.noClaimsNote };
    }
    if (partial) return { ...sources, headline: text.partial, description: text.partialNote, tone: "mixed" };
    if (count("SUPPORTED")) return { ...sources, headline: text.someSupported, description: text.someSupportedNote, tone: "mixed" };
    if (count("MIXED")) return { ...sources, headline: text.sourcesDiffer, description: text.sourcesDifferNote, tone: "mixed" };
    return { ...sources, headline: text.insufficient, description: text.insufficientNote, tone: "mixed" };
  }

  if (verdict.basis === "statistical") {
    // A failed source check that fell back to the style model is still a
    // technical failure: keep the flag and the advice to try again.
    const failure = reason && FAILURE_REASONS.has(reason) ? reason : null;
    const notes = [
      reason ? reasons[reason] : null,
      failure ? text.retryLater : null,
      result.meta?.engine === "demo-heuristic" ? text.demoNote : text.styleOnlyNote,
    ].filter(Boolean).join(" ");
    return { ...base, failure, headline: text.notChecked, description: notes,
      basisLabel: text.basisStyle, tone: "neutral" };
  }

  if (reason && FAILURE_REASONS.has(reason)) {
    return { ...base, failure: reason, headline: text.checkFailed,
      description: `${reasons[reason]} ${text.checkFailedNote}`, basisLabel: text.basisNone, tone: "neutral" };
  }

  if (!review && result.meta?.engine === "unavailable" &&
      (result.meta.engineVersion === "v5-opinion" || result.meta.engineVersion === "v5-no-facts")) {
    const opinion = result.meta.engineVersion === "v5-opinion";
    return { ...base, headline: opinion ? text.opinionsOnly : text.noClaims,
      description: opinion ? text.opinionsOnlyNote : text.noClaimsNote, basisLabel: text.basisNone, tone: "neutral" };
  }

  const description = result.meta?.engineVersion === "source-review-not-retained" ? text.historyReview
    : reason ? reasons[reason] : text.noConclusionNote;
  return { ...base, headline: text.noConclusion, description, basisLabel: text.basisNone, tone: "neutral" };
}

/**
 * Only the person's own wording is shown. Server-written signal titles and
 * descriptions are English or Russian and name the raw class, so they stay out.
 */
export function styleSignalQuotes(result: AnalysisResponse, analyzedText: string) {
  const evidence = new Map<string, EvidenceSpan>();
  for (const item of result.evidence ?? []) {
    if (item.start >= 0 && item.end > item.start && item.end <= analyzedText.length &&
      analyzedText.slice(item.start, item.end) === item.quote) {
      evidence.set(item.id, item);
    }
  }
  const quotes = new Set<string>();
  for (const signal of result.signals ?? []) {
    for (const id of signal.evidenceIds) {
      const quote = evidence.get(id)?.quote.trim();
      if (quote) quotes.add(quote);
    }
  }
  return [...quotes].slice(0, 8);
}
