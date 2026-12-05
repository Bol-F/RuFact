"use client";

import { ChevronDown, ExternalLink, LocateFixed, Search } from "lucide-react";
import type { CheckResultCopy } from "@/lib/check-result-copy";
import { claimCopy } from "@/lib/claim-copy";
import { resolveClaimEvidence } from "@/lib/claim-evidence";
import type { GeminiClaim, GeminiClaimAssessment, GeminiSource } from "@/lib/gemini-review";
import type { AppLocale } from "@/lib/i18n";
import { CLAIM_STATE, StateLabel } from "./claim-state";
import { claimRowId } from "./ProofText";
import { SourceCard } from "./SourceCard";

export interface ClaimDetails {
  evidence: ReturnType<typeof resolveClaimEvidence>;
  /** A replacement fact, only when it has its own validated passage. */
  correction: { text: string } | null;
  /** Correction passages not already shown as the claim's own evidence. */
  correctionEvidence: ReturnType<typeof resolveClaimEvidence>;
}

/** Same rule as before P2: never show a generated fact without its own validated evidence. */
export function claimDetails(claim: GeminiClaim, sources: readonly GeminiSource[]): ClaimDetails {
  const evidence = resolveClaimEvidence(claim.evidence, sources);
  const contradicted = claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED";
  const ownCorrectionEvidence = contradicted && claim.correction
    ? resolveClaimEvidence(claim.correction.evidence, sources) : [];
  const correction = contradicted && claim.correction && ownCorrectionEvidence.length > 0 ? { text: claim.correction.text } : null;
  const correctionEvidence = correction
    ? ownCorrectionEvidence.filter(item => !evidence.some(shown => shown.sourceId === item.sourceId && shown.quote === item.quote))
    : [];
  return { evidence, correction, correctionEvidence };
}

function searchUrl(quote: string, sourceTerm: string) {
  return `https://www.google.com/search?q=${encodeURIComponent(`"${quote}" ${sourceTerm}`)}`;
}

interface ClaimListProps {
  claims: readonly GeminiClaim[];
  sources: readonly GeminiSource[];
  numbers: ReadonlyMap<string, number>;
  located: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  activeClaimId: string | null;
  stateLabels: Record<GeminiClaimAssessment, string>;
  copy: CheckResultCopy;
  locale: AppLocale;
  headingId: string;
  onToggle: (claimId: string) => void;
  onShowInText: (claimId: string) => void;
}

export function ClaimList({ claims, sources, numbers, located, expanded, activeClaimId, stateLabels, copy, locale, headingId, onToggle, onShowInText }: ClaimListProps) {
  const words = claimCopy[locale];
  return (
    <section aria-labelledby={headingId} className="mt-5">
      <h3 id={headingId} className="text-[0.9375rem] font-semibold text-ink">{copy.claims}</h3>
      <ol className="mt-2.5 grid gap-2.5">
        {claims.map(claim => {
          const number = numbers.get(claim.id) ?? 0;
          const state = CLAIM_STATE[claim.assessment];
          const details = claimDetails(claim, sources);
          const contradicted = claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED";
          const opinion = claim.assessment === "NOT_APPLICABLE";
          const quoteCount = details.evidence.length + details.correctionEvidence.length;
          // Opinions have nothing more to show; every factual claim does: its
          // quotes, or the honest note that search found none.
          const hasMore = !opinion;
          const open = hasMore && expanded.has(claim.id);
          const panelId = `${claimRowId(claim.id)}-more`;
          return (
            <li
              key={claim.id}
              id={claimRowId(claim.id)}
              tabIndex={-1}
              className={`scroll-mt-24 rounded-[12px] border bg-surface p-3.5 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-brand sm:p-4 ${activeClaimId === claim.id ? "border-brand" : "border-line"}`}
              data-claim-row={claim.id}
              data-assessment={claim.assessment}
            >
              <h4 className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.875rem]">
                <span className={`inline-grid h-7 min-w-7 place-items-center rounded-full px-1.5 text-[0.8125rem] font-bold tabular-nums ${state.soft} ${state.text}`}>
                  <span className="sr-only">{copy.claimNumber(number)}: </span>
                  <span aria-hidden="true">{number}</span>
                </span>
                <StateLabel assessment={claim.assessment} label={stateLabels[claim.assessment]} />
              </h4>
              <blockquote className="mt-2.5 font-serif text-[1rem] leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere] sm:text-[1.0625rem]" data-testid="claim-original">
                {claim.quote}
              </blockquote>
              <p className="mt-2 text-[0.875rem] leading-relaxed text-ink [overflow-wrap:anywhere]">
                <span className="font-semibold">{contradicted ? words.whyWrong : words.why}: </span>
                <span className="whitespace-pre-wrap text-muted" data-testid="claim-reason">{claim.explanation}</span>
              </p>
              {opinion ? <p className="mt-2 text-[0.8125rem] leading-snug text-muted">{copy.opinionNote}</p> : null}
              {details.correction ? (
                <div className="mt-3 rounded-[8px] bg-supported-soft px-3 py-2.5">
                  <p className="text-[0.8125rem] font-semibold text-supported">{copy.correctionLabel}</p>
                  <p className="mt-0.5 font-serif text-[1rem] leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere]" data-testid="claim-correction">
                    {details.correction.text}
                  </p>
                </div>
              ) : null}
              {!located.has(claim.id) ? <p className="mt-2 text-[0.8125rem] text-muted">{copy.notMarked}</p> : null}

              <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-0">
                {hasMore ? (
                  <button
                    type="button"
                    onClick={() => onToggle(claim.id)}
                    aria-expanded={open}
                    aria-controls={panelId}
                    className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-[0.8125rem] font-semibold text-brand"
                    data-claim-toggle
                  >
                    <ChevronDown size={15} aria-hidden="true" className={`shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
                    {/* The label stays the same; the arrow and aria-expanded carry the state. */}
                    {quoteCount ? copy.showEvidence(quoteCount) : copy.showDetails}
                    <span className="sr-only"> — {copy.claimNumber(number)}</span>
                  </button>
                ) : null}
                {located.has(claim.id) ? (
                  <button
                    type="button"
                    onClick={() => onShowInText(claim.id)}
                    className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-[0.8125rem] font-semibold text-brand"
                  >
                    <LocateFixed size={15} aria-hidden="true" className="shrink-0" />
                    {copy.showInText}
                    <span className="sr-only"> — {copy.claimNumber(number)}</span>
                  </button>
                ) : null}
              </div>

              {hasMore ? (
                <div id={panelId} hidden={!open} className="mt-1 grid gap-3 border-t border-line pt-3">
                  {details.evidence.length ? (
                    <div className="grid gap-2" data-testid="claim-evidence">
                      <p className="text-[0.8125rem] font-semibold text-muted">{copy.quotesHeading}</p>
                      {details.evidence.map(item => <SourceCard key={`${item.sourceId}-${item.quote}`} source={item.source} quote={item.quote} copy={copy} />)}
                    </div>
                  ) : (
                    <p className="text-[0.8125rem] leading-relaxed text-muted">
                      {claim.assessment === "UNVERIFIED" ? copy.noEvidence : copy.noQuotesCited}
                    </p>
                  )}
                  {details.correctionEvidence.length ? (
                    <div className="grid gap-2" data-testid="correction-evidence">
                      <p className="text-[0.8125rem] font-semibold text-muted">{words.correctionEvidence}</p>
                      {details.correctionEvidence.map(item => <SourceCard key={`${item.sourceId}-${item.quote}`} source={item.source} quote={item.quote} copy={copy} />)}
                    </div>
                  ) : null}
                  {claim.needsExternalVerification ? (
                    <a
                      href={searchUrl(claim.quote, copy.searchTerm)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring inline-flex min-h-11 items-center gap-1.5 self-start rounded-md text-[0.8125rem] font-semibold text-brand underline decoration-brand/40 underline-offset-2"
                    >
                      <Search size={14} aria-hidden="true" className="shrink-0" />
                      {copy.searchYourself}
                      <span className="sr-only"> — {copy.claimNumber(number)} {copy.newTab}</span>
                      <ExternalLink size={13} aria-hidden="true" className="shrink-0" />
                    </a>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
