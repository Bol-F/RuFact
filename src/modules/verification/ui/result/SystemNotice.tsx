"use client";

import { AlertTriangle, Clock, ExternalLink, RefreshCw, Square, WifiOff } from "lucide-react";
import { useEffect, useState, type Ref } from "react";
import type { AnalysisErrorKind } from "../../client/analyze-text.ts";
import { checkResultCopy } from "../../copy/check-result-copy.ts";
import { resultStateCopy } from "../../copy/result-state-copy.ts";
import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import { useSignedIn } from "#src/modules/account/ui/SignInButton.tsx";
import { endOfLongWait } from "#src/shared/retry-after.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

export interface AnalysisFailure {
  kind: AnalysisErrorKind;
  retryAfterSeconds: number | null;
  /** Epoch milliseconds, so a Retry-After countdown survives re-renders. */
  occurredAt: number;
}

/**
 * Seconds until a rate-limited check may be retried; 0 when nothing is pending. A wait of hours holds nobody back: on
 * another network the next check may work at once.
 */
export function retryWaitSeconds(error: AnalysisFailure | null, now: number) {
  if (error?.kind !== "rate-limited" || !error.retryAfterSeconds || endOfLongWait(error.retryAfterSeconds)) return 0;
  return Math.max(0, Math.ceil((error.occurredAt + error.retryAfterSeconds * 1000 - now) / 1000));
}

const ICONS: Record<AnalysisErrorKind, typeof AlertTriangle> = {
  cancelled: Square,
  timeout: Clock,
  network: WifiOff,
  "rate-limited": Clock,
  rejected: AlertTriangle,
  unavailable: AlertTriangle,
};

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
  return (
    <button
      type="button"
      onClick={onRetry}
      disabled={retryIn > 0}
      className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-[8px] bg-primary px-4 text-[0.875rem] font-semibold text-primary-ink disabled:cursor-not-allowed disabled:opacity-60"
    >
      <RefreshCw size={15} aria-hidden="true" />
      {retryIn > 0 ? resultStateCopy[locale].retryIn(retryIn) : label}
    </button>
  );
}

/**
 * Whoever signs in has a limit of their own. In a new tab, because leaving this page would lose the text. A browser that was
 * signed out from another one still believes it is signed in; the account page finds that out and offers to sign in.
 */
function SignInLink() {
  const { locale } = useLanguage();
  const { available, signedIn } = useSignedIn();
  if (!available) return null;
  return (
    <a href="/account" target="_blank" rel="noopener noreferrer" className="focus-ring -ml-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 text-[0.875rem] font-semibold text-brand underline decoration-brand/40 underline-offset-4 hover:decoration-brand">
      {signedIn ? accountCopy[locale].myAccount : accountCopy[locale].signInLong}
      <span className="sr-only"> {checkResultCopy[locale].newTab}</span>
      <ExternalLink size={12} aria-hidden="true" className="shrink-0" />
    </a>
  );
}

interface SystemNoticeProps {
  failure: AnalysisFailure;
  retryLabel: string;
  onRetry: () => void;
  focusRef: Ref<HTMLDivElement>;
}

/**
 * A technical outcome, kept visually apart from verdicts: neutral colours, no
 * red, and the reminder that the text was not assessed.
 */
export function SystemNotice({ failure, retryLabel, onRetry, focusRef }: SystemNoticeProps) {
  const { locale } = useLanguage();
  const stateCopy = resultStateCopy[locale];
  const text = stateCopy.errors[failure.kind];
  const opens = failure.kind === "rate-limited" ? endOfLongWait(failure.retryAfterSeconds, failure.occurredAt) : null;
  const cancelled = failure.kind === "cancelled";
  const Icon = ICONS[failure.kind];
  return (
    <div
      ref={focusRef}
      tabIndex={-1}
      className="mt-3 scroll-mt-24 rounded-[12px] bg-sunken p-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-solid focus-visible:outline-brand sm:p-5"
      data-error-kind={failure.kind}
    >
      <div className="flex gap-3.5">
        <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${failure.kind === "rate-limited" ? "bg-brand-soft text-brand" : "bg-unverified-soft text-unverified"}`}>
          <Icon size={cancelled ? 14 : 18} fill={cancelled ? "currentColor" : "none"} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          {/* Only the message is live; the retry countdown stays outside it so a
              screen reader does not repeat it every second. */}
          <div role={cancelled ? "status" : "alert"}>
            <h3 className="text-[0.9375rem] font-semibold text-ink">{opens ? stateCopy.dayUsedUp.title : text.title}</h3>
            <p className="mt-1 text-[0.875rem] leading-relaxed text-muted">
              {opens ? stateCopy.dayUsedUp.body(opens)
                : failure.kind === "rate-limited" && failure.retryAfterSeconds ? stateCopy.serverWait(failure.retryAfterSeconds) : text.body}
              {" "}{stateCopy.textKept}
            </p>
          </div>
          <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1">
            <RetryButton key={failure.occurredAt} error={failure} onRetry={onRetry} label={retryLabel} />
            {opens ? <SignInLink /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
