"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useId, type Ref } from "react";
import type { AnalysisResponse } from "../../client/analyze-text.ts";
import { checkResultCopy } from "../../copy/check-result-copy.ts";
import { claimAssessmentCopy } from "../../copy/claim-copy.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { methodNoteOf } from "../../copy/verdict-copy.ts";
import type { VerdictPresentation, VerdictTone } from "../view-model/verdict-presentation.ts";
import { GirihSeal } from "#src/shared/ui/GirihStar.tsx";
import { CLAIM_STATE, STATE_ORDER } from "./claim-state.tsx";

const ACCENT: Record<VerdictTone, string> = {
  contradicted: "var(--contradicted)",
  supported: "var(--supported)",
  mixed: "var(--mixed)",
  neutral: "var(--unverified)",
};

interface VerdictSummaryProps {
  result: AnalysisResponse;
  verdict: VerdictPresentation;
  locale: AppLocale;
  /** Accessible name prefix, e.g. "Результат". */
  resultAria: string;
  focusRef: Ref<HTMLElement>;
}

/**
 * The overall outcome. For a source check it also counts the claims by state
 * and says how the conclusion was reached.
 */
export function VerdictSummary({ result, verdict, locale, resultAria, focusRef }: VerdictSummaryProps) {
  const descriptionId = useId();
  const review = result.geminiReview?.status === "complete" && verdict.basis === "sources" ? result.geminiReview : null;
  const copy = checkResultCopy[locale];
  const counts = review
    ? STATE_ORDER.map(state => ({ state, n: review.claims.filter(claim => claim.assessment === state).length })).filter(item => item.n > 0)
    : [];

  return (
    <section
      ref={focusRef}
      tabIndex={-1}
      className="mt-5 scroll-mt-24 border-b border-line pb-6 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-solid focus-visible:outline-brand"
      data-verdict-basis={verdict.basis}
      data-verdict-label={verdict.label}
      data-verdict-tone={verdict.tone}
      data-verification-failure={verdict.failure ?? undefined}
      aria-label={`${resultAria}: ${verdict.headline}`}
      aria-describedby={descriptionId}
    >
      <div className="flex items-start gap-3.5 sm:gap-5">
        <GirihSeal tone={verdict.tone} size="large" />
        <div className="min-w-0">
          <h3
            className="break-words text-[1.375rem] leading-snug font-bold tracking-[-0.025em] sm:text-[1.75rem]"
            style={{ color: ACCENT[verdict.tone] }}
            data-verdict-headline
          >
            {verdict.headline}
          </h3>
          <p id={descriptionId} className="mt-1 max-w-[64ch] text-[0.9375rem] leading-relaxed text-ink">
            {verdict.description}
          </p>
        </div>
      </div>

      {review ? (
        <>
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <ul className="flex flex-wrap gap-2" aria-label={copy.claims}>
            {counts.map(({ state, n }) => {
              const { Icon, text, soft } = CLAIM_STATE[state];
              return (
                <li key={state} className={`inline-flex min-h-7 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-semibold ${soft} ${text}`}>
                  <Icon size={13} strokeWidth={2.4} aria-hidden="true" />
                  {copy.countChip(claimAssessmentCopy[locale][state], n)}
                </li>
              );
            })}
          </ul>
          <p className="inline-flex min-h-7 items-center rounded-full bg-sunken px-3 text-[0.8125rem] font-medium text-ink">
            {copy.sourcesFound(review.sources.length)}
          </p>
          </div>
          {review.coverage === "partial" ? (
            <p className="mt-3 rounded-[8px] bg-mixed-soft px-3 py-2 text-[0.8125rem] leading-relaxed text-mixed" data-testid="claim-partial-coverage">
              {copy.partialHint}
            </p>
          ) : null}
          <p className="mt-3 max-w-[72ch] text-[0.8125rem] leading-relaxed text-muted" data-method-note>
            {methodNoteOf(review.model, locale)}{" "}
            {/* A new tab: leaving this page would lose the result. */}
            <Link href="/model" target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex items-center gap-1 rounded-sm font-semibold text-brand underline decoration-brand/40 underline-offset-2">
              {copy.methodLink}
              <span className="sr-only"> {copy.newTab}</span>
              <ExternalLink size={12} aria-hidden="true" className="shrink-0" />
            </Link>
          </p>
        </>
      ) : null}
    </section>
  );
}
