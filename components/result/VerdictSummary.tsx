"use client";

import { AlertTriangle, CheckCircle2, CircleHelp, ExternalLink, SearchCheck } from "lucide-react";
import Link from "next/link";
import { useId, type Ref } from "react";
import type { AnalysisResponse } from "@/lib/api";
import { checkResultCopy } from "@/lib/check-result-copy";
import { claimAssessmentCopy } from "@/lib/claim-copy";
import type { AppLocale } from "@/lib/i18n";
import { verdictCopy } from "@/lib/verdict-copy";
import type { VerdictPresentation, VerdictTone } from "@/lib/verdict-presentation";
import { CLAIM_STATE, STATE_ORDER } from "./claim-state";

const TONE: Record<VerdictTone, { icon: string; accent: string; Icon: typeof CircleHelp }> = {
  contradicted: { icon: "bg-contradicted-soft text-contradicted", accent: "var(--contradicted)", Icon: AlertTriangle },
  supported: { icon: "bg-supported-soft text-supported", accent: "var(--supported)", Icon: CheckCircle2 },
  mixed: { icon: "bg-mixed-soft text-mixed", accent: "var(--mixed)", Icon: SearchCheck },
  neutral: { icon: "bg-unverified-soft text-unverified", accent: "var(--unverified)", Icon: CircleHelp },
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
  const tone = TONE[verdict.tone];
  const review = result.geminiReview?.status === "complete" && verdict.basis === "sources" ? result.geminiReview : null;
  const copy = checkResultCopy[locale];
  const counts = review
    ? STATE_ORDER.map(state => ({ state, n: review.claims.filter(claim => claim.assessment === state).length })).filter(item => item.n > 0)
    : [];

  return (
    <section
      ref={focusRef}
      tabIndex={-1}
      className="mt-3 scroll-mt-24 border-b border-line pb-4 pt-1 outline-none sm:pb-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-solid focus-visible:outline-brand"
      data-verdict-basis={verdict.basis}
      data-verdict-label={verdict.label}
      data-verdict-tone={verdict.tone}
      data-verification-failure={verdict.failure ?? undefined}
      aria-label={`${resultAria}: ${verdict.headline}`}
      aria-describedby={descriptionId}
    >
      <div className="flex items-start gap-3 sm:gap-4">
        <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tone.icon}`}>
          <tone.Icon size={19} strokeWidth={2.1} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3
            className="break-words text-[1.1875rem] leading-snug font-semibold tracking-[-0.01em] sm:text-[1.375rem]"
            style={{ color: tone.accent }}
            data-verdict-headline
          >
            {verdict.headline}
          </h3>
          <p id={descriptionId} className="mt-1 max-w-[64ch] text-[0.875rem] leading-relaxed text-ink">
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
            {verdictCopy[locale].methodNote}{" "}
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
