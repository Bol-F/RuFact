"use client";

import { ChevronDown, ExternalLink } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";
import { checkResultCopy } from "../../copy/check-result-copy.ts";
import { claimAssessmentCopy } from "../../copy/claim-copy.ts";
import { safeSourceHref } from "../../domain/claim-evidence.ts";
import { RATE_TABLE_MODEL, type GeminiClaim, type GeminiReviewComplete } from "../../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { layoutProofText } from "../view-model/proof-text.ts";
import { sourceDomain } from "../view-model/source-link.ts";
import { ClaimList, claimDetails } from "./ClaimList.tsx";
import { claimRowId, markId, ProofText } from "./ProofText.tsx";

interface SourceReviewProps {
  review: GeminiReviewComplete;
  analyzedText: string;
  locale: AppLocale;
}

/**
 * The claim a reader needs first, opened from the start: a contradiction, then
 * disagreeing sources, or the only factual claim of a short text.
 */
export function leadClaim(claims: readonly GeminiClaim[]) {
  const factual = claims.filter(claim => claim.kind === "FACTUAL");
  return factual.find(claim => claim.assessment === "CONTRADICTED")
    ?? factual.find(claim => claim.assessment === "MIXED")
    ?? (factual.length === 1 ? factual[0] : null);
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Focus a node and scroll it into view. A claim row can be taller than a phone
 * screen, so it is aligned to the top (its scroll margin keeps it clear of the
 * header); a phrase in the text is centred.
 */
function reveal(node: HTMLElement | null, block: ScrollLogicalPosition) {
  if (!node) return;
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block, behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

/** Marked text, claim list, and the sources the claims did not cite. */
export function SourceReview({ review, analyzedText, locale }: SourceReviewProps) {
  const copy = checkResultCopy[locale];
  const stateLabels = claimAssessmentCopy[locale];
  const textHeadingId = useId();
  const claimsHeadingId = useId();
  const sourcesHeadingId = useId();

  const layout = useMemo(() => layoutProofText(analyzedText, review.claims), [analyzedText, review.claims]);
  const numbers = useMemo(() => new Map(review.claims.map((claim, index) => [claim.id, index + 1])), [review.claims]);
  const lead = leadClaim(review.claims);
  // On a confirmed text the model still fills this list, with remarks such as "None" or "The text is very short".
  const signs = review.label === "REAL" ? [] : review.warningSigns;
  // Every contradicted claim opens with its quotes, so a correction is never
  // shown without the passage it rests on.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(review.claims
    .filter(claim => claim.id === lead?.id || (claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED"))
    .map(claim => claim.id)));
  const [activeClaimId, setActiveClaimId] = useState<string | null>(lead?.id ?? null);

  const toggle = useCallback((claimId: string) => {
    setActiveClaimId(claimId);
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(claimId)) next.delete(claimId); else next.add(claimId);
      return next;
    });
  }, []);

  // Phrase -> claim: open the claim and move focus to it.
  const selectFromText = useCallback((claimId: string) => {
    setActiveClaimId(claimId);
    setExpanded(current => current.has(claimId) ? current : new Set(current).add(claimId));
    requestAnimationFrame(() => reveal(document.getElementById(claimRowId(claimId)), "start"));
  }, []);

  // Claim -> phrase: move focus back to the marked phrase.
  const showInText = useCallback((claimId: string) => {
    setActiveClaimId(claimId);
    reveal(document.getElementById(markId(claimId)), "center");
  }, []);

  const cited = new Set(review.claims.flatMap(claim => {
    const details = claimDetails(claim, review.sources);
    return [...details.evidence, ...details.correctionEvidence].map(item => item.sourceId);
  }));
  const listedSources = review.sources.filter(source => !cited.has(source.id) && safeSourceHref(source));

  return (
    <div data-source-review>
      <ProofText
        layout={layout}
        claims={review.claims}
        numbers={numbers}
        stateLabels={stateLabels}
        activeClaimId={activeClaimId}
        copy={copy}
        headingId={textHeadingId}
        onSelect={selectFromText}
      />
      <ClaimList
        claims={review.claims}
        sources={review.sources}
        numbers={numbers}
        located={layout.located}
        expanded={expanded}
        activeClaimId={activeClaimId}
        stateLabels={stateLabels}
        copy={copy}
        locale={locale}
        headingId={claimsHeadingId}
        onToggle={toggle}
        onShowInText={showInText}
      />
      {listedSources.length ? (
        <section aria-labelledby={sourcesHeadingId} className="mt-5">
          <h3 id={sourcesHeadingId} className="text-[0.9375rem] font-semibold text-ink">
            {cited.size ? copy.otherSources : copy.foundSources}
          </h3>
          <ul aria-labelledby={sourcesHeadingId} className="mt-1.5 grid">
            {listedSources.map(source => (
              <li key={source.id} className="min-w-0">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring flex min-h-11 min-w-0 items-start gap-2 rounded-md py-1.5 text-[0.875rem] leading-snug"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{sourceDomain(source)}</span>
                    <span className="block text-brand underline decoration-brand/40 underline-offset-2 [overflow-wrap:anywhere]">{source.title}</span>
                  </span>
                  <span className="sr-only">{copy.newTab}</span>
                  <ExternalLink size={13} aria-hidden="true" className="mt-1 shrink-0 text-brand" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {review.model !== RATE_TABLE_MODEL && (signs.length || review.explanation) ? (
        <details className="group mt-4 rounded-[10px] border border-line bg-surface">
          <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[10px] px-3.5 text-[0.875rem] font-semibold text-ink marker:hidden">
            <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-200 group-open:rotate-180" />
            {copy.modelNotes}
          </summary>
          <div className="grid gap-2 border-t border-line px-3.5 py-3 text-[0.8125rem] leading-relaxed text-muted">
            {review.explanation ? (
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                <span className="font-semibold text-ink">{copy.modelSummary}: </span>
                {review.explanation}
              </p>
            ) : null}
            {signs.length ? (
              <ul className="grid list-disc gap-1.5 pl-4">
                {signs.map((sign, index) => <li key={`${index}-${sign}`} className="[overflow-wrap:anywhere]">{sign}</li>)}
              </ul>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
