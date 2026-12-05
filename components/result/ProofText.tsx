"use client";

import type { MouseEvent } from "react";
import type { CheckResultCopy } from "@/lib/check-result-copy";
import type { GeminiClaim, GeminiClaimAssessment } from "@/lib/gemini-review";
import { hasUncheckedWords, type ProofLayout } from "@/lib/proof-text";
import { CLAIM_STATE, STATE_ORDER, UNCHECKED_STATE } from "./claim-state";

interface ProofTextProps {
  layout: ProofLayout;
  claims: readonly GeminiClaim[];
  /** Number shown for each claim id (its place in the claim list). */
  numbers: ReadonlyMap<string, number>;
  stateLabels: Record<GeminiClaimAssessment, string>;
  activeClaimId: string | null;
  copy: CheckResultCopy;
  headingId: string;
  onSelect: (claimId: string) => void;
}

export function markId(claimId: string) {
  return `mark-${claimId}`;
}

export function claimRowId(claimId: string) {
  return `row-${claimId}`;
}

/** The checked text in the user's own words, with each claim marked in place. */
export function ProofText({ layout, claims, numbers, stateLabels, activeClaimId, copy, headingId, onSelect }: ProofTextProps) {
  const byId = new Map(claims.map(claim => [claim.id, claim]));
  const shownStates = STATE_ORDER.filter(state => claims.some(claim => claim.assessment === state && layout.located.has(claim.id)));
  const showUnchecked = layout.segments.some(hasUncheckedWords);

  const select = (claimId: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    // Without JavaScript the link still jumps to the claim; with it, the claim
    // also opens and takes focus.
    event.preventDefault();
    onSelect(claimId);
  };

  return (
    <section aria-labelledby={headingId} className="mt-4 rounded-[12px] bg-sunken px-3.5 py-4 sm:px-5 sm:py-5" data-proof-text>
      <h3 id={headingId} className="text-[0.9375rem] font-semibold text-ink">{copy.yourText}</h3>
      <p className="mt-1 text-[0.8125rem] leading-snug text-muted">{copy.yourTextNote}</p>
      <p className="proof-text mt-3 max-w-[62ch] font-serif text-[1.0625rem] leading-[1.85] whitespace-pre-wrap text-ink [overflow-wrap:anywhere] sm:text-[1.125rem]">
        {layout.segments.map(segment => {
          if (segment.type === "text") {
            return hasUncheckedWords(segment)
              ? <span key={segment.start} className="text-muted" data-unchecked>{segment.text}</span>
              : <span key={segment.start}>{segment.text}</span>;
          }
          const claim = byId.get(segment.claimId);
          const number = numbers.get(segment.claimId);
          if (!claim || number === undefined) return <span key={segment.start}>{segment.text}</span>;
          const opinion = claim.assessment === "NOT_APPLICABLE";
          return (
            <a
              key={segment.start}
              id={markId(claim.id)}
              href={`#${claimRowId(claim.id)}`}
              onClick={select(claim.id)}
              aria-current={activeClaimId === claim.id ? "true" : undefined}
              className="claim-mark focus-ring rounded-[3px]"
              data-assessment={claim.assessment}
              data-claim-mark={claim.id}
            >
              <sup aria-hidden="true" className={`claim-mark-number ${CLAIM_STATE[claim.assessment].text}`}>{number}</sup>
              {opinion ? <span aria-hidden="true" className="claim-mark-bracket">⌈</span> : null}
              {segment.text}
              {opinion ? <span aria-hidden="true" className="claim-mark-bracket">⌋</span> : null}
              <span className="sr-only">{copy.markSuffix(number, stateLabels[claim.assessment])}</span>
            </a>
          );
        })}
      </p>
      {shownStates.length || showUnchecked ? (
        <ul aria-label={copy.legend} className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[0.8125rem] text-muted">
          {shownStates.map(state => (
            <li key={state} className="inline-flex items-center gap-2">
              <span aria-hidden="true" className="claim-legend-line" data-assessment={state} />
              {stateLabels[state]}
            </li>
          ))}
          {showUnchecked ? (
            <li className="inline-flex items-center gap-2">
              <UNCHECKED_STATE.Icon size={14} aria-hidden="true" />
              {copy.uncheckedLegend}
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}
