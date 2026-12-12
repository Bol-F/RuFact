"use client";

import { ChartNoAxesColumn } from "lucide-react";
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

const RESULT_CARD_CLASS = "analysis-result";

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

  const heading = (
    <h2 className="result-heading">
      <ChartNoAxesColumn size={21} strokeWidth={2.4} aria-hidden="true" />
      {copy.result.heading}
    </h2>
  );

  // A result is shown only after an explicit check or history restore, in every language.
  if (status === "initial" || (!result && status === "success")) {
    return (
      <article className="analysis-result result-empty">
        <header>{heading}</header>
        <div className="result-empty-body">
          <div className="report-illustration" aria-hidden="true" />
          <h3>{{ uz: "Natija shu yerda ko‘rinadi", ru: "Здесь появится результат", en: "Your results will appear here" }[locale]}</h3>
          <p>{{
            uz: "Matn kiriting yoki fayl yuklang va «Matnni tekshirish» tugmasini bosing.",
            ru: "Введите текст или загрузите файл и нажмите «Проверить текст».",
            en: "Enter text or upload a file, then select “Check text”.",
          }[locale]}</p>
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
        {heading}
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
