"use client";

import { SearchCheck } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import type { AnalysisResponse } from "@/lib/api";
import { resultStateCopy } from "@/lib/result-state-copy";
import { verdictCopy } from "@/lib/verdict-copy";
import { describeVerdict } from "@/lib/verdict-presentation";
import { CalculationPanel } from "./CalculationPanel";
import { ResultActions } from "./ResultActions";
import { StyleSignalDetails } from "./StyleSignalDetails";
import { useLanguage } from "./LanguageProvider";
import { PendingState } from "./result/PendingState";
import { SourceReview } from "./result/SourceReview";
import { SystemNotice, type AnalysisFailure } from "./result/SystemNotice";
import { VerdictSummary } from "./result/VerdictSummary";

export { retryWaitSeconds, type AnalysisFailure } from "./result/SystemNotice";

export type AnalysisStatus = "initial" | "loading" | "success" | "error";

const RESULT_CARD_CLASS = "analysis-result min-w-0 rounded-[16px] border border-line bg-surface p-3.5 shadow-[var(--shadow)] sm:rounded-[20px] sm:p-5 sm:pb-6";

interface AnalysisResultProps {
  result: AnalysisResponse | null;
  analyzedText: string;
  status: AnalysisStatus;
  timestamp: string;
  error: AnalysisFailure | null;
  onRetry: () => void;
  onCancel?: () => void;
  /** Starts over: clears the text and the result. */
  onNewCheck?: () => void;
  /** Whether the pending check asked for a source check; null while that is not known yet. */
  sourcesRequested?: boolean | null;
  /** Changes with every finished check, so each outcome mounts a fresh node. */
  outcomeId?: number;
}

/** Moves focus to a node without yanking the page when it is already visible. */
function revealAndFocus(node: HTMLElement) {
  node.focus({ preventScroll: true });
  const rect = node.getBoundingClientRect();
  if (rect.top >= 0 && rect.top <= window.innerHeight - 96) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  node.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
}

export function AnalysisResult({
  result,
  analyzedText,
  status,
  timestamp,
  error,
  onRetry,
  onCancel,
  onNewCheck,
  sourcesRequested = true,
  outcomeId = 0,
}: AnalysisResultProps) {
  const { locale, copy } = useLanguage();
  const stateCopy = resultStateCopy[locale];

  // When a check finishes, focus lands on its outcome so keyboard and screen
  // reader users hear the result instead of a page-wide live region.
  // The request is armed when a check starts and consumed by the first outcome
  // node that mounts afterwards, so focus goes to the new outcome on mount,
  // never to whatever was on screen before. A remount caused by something
  // else (such as a language change) never steals focus from the text field.
  const awaitingOutcome = useRef(false);
  const registerFocusTarget = useCallback((node: HTMLElement | null) => {
    if (node && awaitingOutcome.current) {
      awaitingOutcome.current = false;
      revealAndFocus(node);
    }
  }, []);
  // Starting a check disables the field and the button, or removes the retry
  // button. Focus then moves to the waiting state instead of the page body.
  const registerPending = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const active = document.activeElement;
    if (!active || active === document.body || active.closest("#analyzer")) revealAndFocus(node);
  }, []);
  useEffect(() => {
    if (status === "loading") awaitingOutcome.current = true;
    else if (status === "initial") awaitingOutcome.current = false;
  }, [status]);

  // A result is shown only after an explicit check or history restore, in every language.
  if (status === "initial" || (!result && status === "success")) {
    return (
      <article className={`${RESULT_CARD_CLASS} result-empty`}>
        <header className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-brand-soft text-brand sm:h-9 sm:w-9 sm:rounded-[11px]" aria-hidden="true"><SearchCheck size={18} strokeWidth={2} /></span>
          <h2 className="min-w-0 break-words text-[0.875rem] font-semibold text-ink sm:text-[1rem]">{copy.result.heading}</h2>
        </header>
        <div className="result-empty-body">
          <span className="result-empty-icon" aria-hidden="true"><SearchCheck size={36} strokeWidth={1.6} /></span>
          <h3 className="font-serif">{copy.analyzer.submit}</h3>
          <p>{copy.emptyResult.description}</p>
        </div>
      </article>
    );
  }

  const verdict = result ? describeVerdict(result, locale) : null;
  const review = result?.geminiReview;
  const isDemo = result?.meta?.engine === "demo-heuristic";
  // A failure is always described by kind; an unknown one reads as a service outage.
  const failure: AnalysisFailure = error ?? { kind: "unavailable", retryAfterSeconds: null, occurredAt: 0 };

  return (
    <article aria-busy={status === "loading"} className={RESULT_CARD_CLASS}>
      <header className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
        <div className="flex min-w-0 flex-1 basis-[12rem] items-center gap-2 sm:gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-brand-soft text-brand sm:h-9 sm:w-9 sm:rounded-[11px]">
            <SearchCheck size={18} strokeWidth={2} aria-hidden="true" />
          </span>
          <h2 className="min-w-0 break-words text-[0.875rem] font-semibold text-ink sm:text-[1rem]">
            {copy.result.heading}
          </h2>
        </div>
        {result && verdict && status === "success" ? (
          <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1">
            <span className="rounded-full bg-sunken px-2.5 py-0.5 text-[0.8125rem] font-semibold text-muted" data-verdict-basis-label>
              {isDemo && verdict.basis === "statistical" ? copy.result.demo : verdict.basisLabel}
            </span>
            <time className="text-right text-[0.8125rem] leading-tight font-medium text-muted">{timestamp}</time>
          </div>
        ) : null}
      </header>

      {/* The outcome replaces the waiting state at once. Waiting for an exit
          animation could leave a finished check looking unfinished. */}
      {status === "loading" ? (
        <PendingState key="loading" onCancel={onCancel} sourcesRequested={sourcesRequested} focusRef={registerPending} />
      ) : status === "error" ? (
        <SystemNotice
          key={`error-${outcomeId}`}
          failure={failure}
          onRetry={onRetry}
          retryLabel={failure.kind === "cancelled" ? stateCopy.checkAgain : copy.result.retry}
          focusRef={registerFocusTarget}
        />
      ) : result && verdict ? (
        <div key={`result-${outcomeId}`}>
          <VerdictSummary result={result} verdict={verdict} locale={locale} resultAria={copy.result.resultAria} focusRef={registerFocusTarget} />

          {verdict.basis === "sources" && review?.status === "complete" ? (
            <SourceReview review={review} analyzedText={analyzedText} locale={locale} />
          ) : null}
          {verdict.basis === "calculation" ? <CalculationPanel result={result} /> : null}
          {verdict.basis === "statistical" ? <StyleSignalDetails result={result} analyzedText={analyzedText} /> : null}

          <p className="mt-4 text-[0.8125rem] leading-relaxed text-muted">
            {verdict.basis === "calculation" ? verdictCopy[locale].calculationDisclaimer : copy.result.disclaimer}
          </p>

          <ResultActions result={result} analyzedText={analyzedText} timestamp={timestamp} onNewCheck={onNewCheck} />
        </div>
      ) : null}
    </article>
  );
}
