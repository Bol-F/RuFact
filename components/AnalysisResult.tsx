"use client";

import {
  AlertTriangle,
  CheckCircle2,
  CircleHelp,
  Info,
  RefreshCw,
  SearchCheck,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { AnalysisErrorKind, AnalysisResponse } from "@/lib/api";
import { resultStateCopy } from "@/lib/result-state-copy";
import { verdictCopy } from "@/lib/verdict-copy";
import { describeVerdict, type VerdictTone } from "@/lib/verdict-presentation";
import { CalculationPanel } from "./CalculationPanel";
import { GeminiReviewPanel } from "./GeminiReviewPanel";
import { LoadingState } from "./LoadingState";
import { ResultActions } from "./ResultActions";
import { StyleSignalDetails } from "./StyleSignalDetails";
import { useLanguage } from "./LanguageProvider";

export type AnalysisStatus = "initial" | "loading" | "success" | "error";

export interface AnalysisFailure {
  kind: AnalysisErrorKind;
  retryAfterSeconds: number | null;
  /** Epoch milliseconds, so a Retry-After countdown survives re-renders. */
  occurredAt: number;
}

const RESULT_CARD_CLASS = "analysis-result min-w-0 rounded-[16px] border border-white/70 bg-[rgba(255,248,246,0.91)] p-3.5 shadow-[0_12px_28px_rgba(59,40,34,0.09)] sm:rounded-[22px] sm:p-6 sm:pb-8 sm:shadow-[0_20px_42px_rgba(59,40,34,0.11)]";

const TONE_STYLES: Record<VerdictTone, { panel: string; badge: string; accent: string; Icon: typeof CircleHelp }> = {
  contradicted: { panel: "border-[#f2d9d4] bg-[linear-gradient(110deg,#ffefec,#fae6e2)]", badge: "bg-[#f5c8c8] text-[#c63840]", accent: "#b3262d", Icon: AlertTriangle },
  supported: { panel: "border-[#d6e7d8] bg-[linear-gradient(110deg,#eef7ef,#e3f0e5)]", badge: "bg-[#cfe4d2] text-[#347a4d]", accent: "#2f7447", Icon: CheckCircle2 },
  mixed: { panel: "border-[#e8d9b9] bg-[#fff7e9]", badge: "bg-[#f0e2c8] text-[#8a622f]", accent: "#8a622f", Icon: SearchCheck },
  neutral: { panel: "border-[#d6dde5] bg-[#f2f5f7]", badge: "bg-[#e1e7ed] text-[#4a5f73]", accent: "#29465f", Icon: CircleHelp },
};

interface AnalysisResultProps {
  result: AnalysisResponse | null;
  analyzedText: string;
  status: AnalysisStatus;
  timestamp: string;
  error: AnalysisFailure | null;
  onRetry: () => void;
  onCancel?: () => void;
  /** Whether the pending check asked for a source check. */
  sourcesRequested?: boolean;
  /** Changes with every finished check, so each outcome mounts a fresh node. */
  outcomeId?: number;
}

/** Moves focus to a new result or error without yanking the page when it is already visible. */
function revealAndFocus(node: HTMLElement) {
  node.focus({ preventScroll: true });
  const rect = node.getBoundingClientRect();
  if (rect.top >= 0 && rect.top <= window.innerHeight - 96) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  node.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
}

/** Seconds until a rate-limited check may be retried; 0 when nothing is pending. */
export function retryWaitSeconds(error: AnalysisFailure | null, now: number) {
  if (error?.kind !== "rate-limited" || !error.retryAfterSeconds) return 0;
  return Math.max(0, Math.ceil((error.occurredAt + error.retryAfterSeconds * 1000 - now) / 1000));
}

/**
 * Mounted afresh for every failure (keyed by its time), so the clock starts at
 * the failure instead of whenever the result card first rendered.
 */
function RetryButton({ error, label, onRetry }: { error: AnalysisFailure; label: string; onRetry: () => void }) {
  const { locale } = useLanguage();
  const [now, setNow] = useState(() => Date.now());
  const retryIn = retryWaitSeconds(error, now);
  useEffect(() => {
    if (retryIn <= 0) return;
    const timeoutId = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => window.clearTimeout(timeoutId);
  }, [now, retryIn]);
  const isCancelled = error.kind === "cancelled";
  return (
    <button
      type="button"
      onClick={onRetry}
      disabled={retryIn > 0}
      className={`focus-ring mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-[0.8125rem] font-bold text-white disabled:cursor-not-allowed disabled:opacity-60 ${isCancelled ? "bg-[#29465f]" : "bg-[#a83a3e]"}`}
    >
      <RefreshCw size={15} aria-hidden="true" />
      {retryIn > 0 ? resultStateCopy[locale].retryIn(retryIn) : label}
    </button>
  );
}

export function AnalysisResult({
  result,
  analyzedText,
  status,
  timestamp,
  error,
  onRetry,
  onCancel,
  sourcesRequested = true,
  outcomeId = 0,
}: AnalysisResultProps) {
  const { locale, copy } = useLanguage();
  const stateCopy = resultStateCopy[locale];
  const descriptionId = useId();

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
  useEffect(() => {
    if (status === "loading") awaitingOutcome.current = true;
    else if (status === "initial") awaitingOutcome.current = false;
  }, [status]);

  // A result is shown only after an explicit check or history restore, in every language.
  if (status === "initial" || (!result && status === "success")) {
    return (
      <article className={`${RESULT_CARD_CLASS} result-empty`}>
        <header className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#e2edf6] text-[#285b87] sm:h-9 sm:w-9 sm:rounded-[11px]" aria-hidden="true"><SearchCheck size={18} strokeWidth={2} /></span>
          <h2 className="min-w-0 break-words text-[0.75rem] font-extrabold text-[#112f4d] sm:text-[1rem]">{copy.result.heading}</h2>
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
  const tone = TONE_STYLES[verdict?.tone ?? "neutral"];
  const ToneIcon = tone.Icon;
  const review = result?.geminiReview;
  const isDemo = result?.meta?.engine === "demo-heuristic";
  // A failure is always described by kind; an unknown one reads as a service outage.
  const failure: AnalysisFailure = error ?? { kind: "unavailable", retryAfterSeconds: null, occurredAt: 0 };
  const errorText = stateCopy.errors[failure.kind];
  const isCancelled = failure.kind === "cancelled";

  return (
    <article
      aria-busy={status === "loading"}
      className={RESULT_CARD_CLASS}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
        <div className="flex min-w-0 flex-1 basis-[12rem] items-center gap-2 sm:gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[#e2edf6] text-[#285b87] sm:h-9 sm:w-9 sm:rounded-[11px]">
            <SearchCheck size={18} strokeWidth={2} aria-hidden="true" />
          </span>
          <h2 className="min-w-0 break-words text-[0.75rem] font-extrabold text-[#112f4d] sm:text-[1rem]">
            {copy.result.heading}
          </h2>
        </div>
        {result && verdict && status === "success" ? <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          <span className="rounded-md bg-[#e6ebf0] px-2 py-0.5 text-[0.6875rem] font-bold text-[#3c5064] sm:py-1 sm:text-[0.75rem]" data-verdict-basis-label>
            {isDemo && verdict.basis === "statistical" ? copy.result.demo : verdict.basisLabel}
          </span>
          <time className="max-w-[72px] text-right text-[0.5rem] leading-tight font-medium text-[#5b6779] sm:max-w-none sm:text-[0.6875rem]">
            {timestamp}
          </time>
        </div> : null}
      </header>

      {/* The outcome replaces the waiting state at once. Waiting for an exit
          animation could leave a finished check looking unfinished. */}
        {status === "loading" ? (
          <div key="loading">
            <LoadingState onCancel={onCancel} sourcesRequested={sourcesRequested} />
          </div>
        ) : status === "error" ? (
          <div
            key={`error-${outcomeId}`}
            ref={registerFocusTarget}
            tabIndex={-1}
            className={`mt-5 scroll-mt-24 rounded-[15px] border p-5 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4f82ce] ${isCancelled ? "border-[#d6dde5] bg-[#f2f5f7]" : "border-[#efc9c4] bg-[#fff0ed]"}`}
            data-error-kind={failure.kind}
          >
            <div className="flex gap-3">
              {isCancelled
                ? <Square className="mt-1 shrink-0 text-[#4a5f73]" size={16} fill="currentColor" aria-hidden="true" />
                : <AlertTriangle className="mt-0.5 shrink-0 text-[#be3f43]" size={21} aria-hidden="true" />}
              <div>
                {/* Only the message is live; the retry countdown stays outside it
                    so a screen reader does not repeat it every second. */}
                <div role={isCancelled ? "status" : "alert"}>
                  <h3 className={`text-[0.9375rem] font-extrabold ${isCancelled ? "text-[#29465f]" : "text-[#a93239]"}`}>
                    {errorText.title}
                  </h3>
                  <p className="mt-1 text-[0.8125rem] leading-relaxed text-[#5f5358]">
                    {failure.kind === "rate-limited" && failure.retryAfterSeconds
                      ? stateCopy.serverWait(failure.retryAfterSeconds) : errorText.body}
                    {" "}{stateCopy.textKept}
                  </p>
                </div>
                <RetryButton key={failure.occurredAt} error={failure} onRetry={onRetry}
                  label={isCancelled ? stateCopy.checkAgain : copy.result.retry} />
              </div>
            </div>
          </div>
        ) : result && verdict ? (
          <div key={`result-${outcomeId}`}>
            <section
              ref={registerFocusTarget}
              tabIndex={-1}
              className={`mt-2.5 flex scroll-mt-24 items-start gap-2.5 rounded-[12px] border px-3 py-3 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4f82ce] sm:mt-3 sm:gap-4 sm:rounded-[15px] sm:px-4 sm:py-4 ${tone.panel}`}
              data-verdict-basis={verdict.basis}
              data-verdict-label={verdict.label}
              data-verdict-tone={verdict.tone}
              data-verification-failure={verdict.failure ?? undefined}
              aria-label={`${copy.result.resultAria}: ${verdict.headline}`}
              aria-describedby={descriptionId}
            >
              <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] sm:h-10 sm:w-10 sm:rounded-[12px] ${tone.badge}`}>
                <ToneIcon size={19} strokeWidth={2.1} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3
                  className="break-words text-[1.125rem] leading-snug font-extrabold tracking-[-0.015em] sm:text-[1.375rem]"
                  style={{ color: tone.accent }}
                  data-verdict-headline
                >
                  {verdict.headline}
                </h3>
                <p id={descriptionId} className="mt-1 max-w-[38rem] text-[0.8125rem] leading-[1.5] text-[#4f5a68] sm:text-[0.875rem]">
                  {verdict.description}
                </p>
              </div>
            </section>

            {verdict.basis !== "calculation" && review?.status === "complete" ? (
              <GeminiReviewPanel review={review} />
            ) : null}

            {verdict.basis === "calculation" ? <CalculationPanel result={result} /> : null}
            {verdict.basis === "statistical" ? <StyleSignalDetails result={result} analyzedText={analyzedText} /> : null}

            <aside className="mt-3 flex gap-2 rounded-[11px] bg-[#e7eef9] px-3 py-2.5 text-[#3c608e] sm:mt-4 sm:gap-3 sm:rounded-[13px] sm:px-4 sm:py-3">
              <Info className="mt-0.5 shrink-0" size={16} fill="#5f8ed8" color="white" aria-hidden="true" />
              <p className="text-[0.6875rem] leading-[1.5] sm:text-[0.75rem] sm:leading-[1.55]">
                {verdict.basis === "calculation" ? verdictCopy[locale].calculationDisclaimer : copy.result.disclaimer}
              </p>
            </aside>

            <ResultActions
              result={result}
              analyzedText={analyzedText}
              timestamp={timestamp}
            />
          </div>
        ) : null}
    </article>
  );
}
