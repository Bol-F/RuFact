"use client";

import { ScanSearch, Square } from "lucide-react";
import { useEffect, useId, useState, type Ref } from "react";
import { resultStateCopy } from "@/lib/result-state-copy";
import { CHECK_STATE_EVENT } from "@/lib/mascot";
import { useLanguage } from "../LanguageProvider";

interface PendingStateProps {
  onCancel?: () => void;
  /** null while the route is not known yet: no path is named. */
  sourcesRequested?: boolean | null;
  focusRef: Ref<HTMLDivElement>;
}

/**
 * Waiting for a check. It shows only what is known: the elapsed time and a
 * way to stop waiting. No invented progress stages: the server reports none.
 */
export function PendingState({ onCancel, sourcesRequested = true, focusRef }: PendingStateProps) {
  const { copy, locale } = useLanguage();
  const stateCopy = resultStateCopy[locale];
  const titleId = useId();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(CHECK_STATE_EVENT, { detail: true }));
    return () => { window.dispatchEvent(new CustomEvent(CHECK_STATE_EVENT, { detail: false })); };
  }, []);

  useEffect(() => {
    const startedAt = Date.now();
    const intervalId = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  return (
    // The start of a check is announced by a persistent live region in the
    // workspace; a region mounted already filled is not reliably announced.
    // The group takes focus when the control that started the check is
    // disabled, so keyboard focus never falls back to the page body.
    <div
      ref={focusRef}
      role="group"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="mt-3 rounded-[12px] p-1 pt-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-solid focus-visible:outline-brand"
      data-pending-state
    >
      <div className="flex items-start gap-3.5">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
          <ScanSearch size={19} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p id={titleId} className="text-[1rem] font-semibold text-ink sm:text-[1.0625rem]">{copy.loading.title}</p>
          {sourcesRequested === null ? null : (
            <p className="mt-1 text-[0.875rem] leading-relaxed text-muted">
              {sourcesRequested ? stateCopy.loadingSources : stateCopy.loadingStyle}
            </p>
          )}
        </div>
      </div>
      <div className="mt-4 grid gap-2.5" aria-hidden="true">
        <span className="pending-line block h-3 w-[92%] rounded-[4px] bg-line" />
        <span className="pending-line block h-3 w-[74%] rounded-[4px] bg-line" />
        <span className="pending-line block h-3 w-[83%] rounded-[4px] bg-line" />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-[8px] border border-field bg-surface px-4 text-[0.875rem] font-semibold text-ink hover:bg-sunken"
          >
            <Square size={12} fill="currentColor" aria-hidden="true" />
            {stateCopy.stopWaiting}
          </button>
        ) : null}
        <p className="text-[0.8125rem] tabular-nums text-muted" aria-hidden="true" data-loading-elapsed>
          {stateCopy.elapsed(elapsed)}
        </p>
      </div>
      <p className="mt-3 text-[0.8125rem] leading-relaxed text-muted">{copy.loading.wait}</p>
    </div>
  );
}
