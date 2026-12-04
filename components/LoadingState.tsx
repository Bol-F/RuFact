"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Info, ScanSearch, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { resultStateCopy } from "@/lib/result-state-copy";
import { useLanguage } from "./LanguageProvider";

interface LoadingStateProps {
  onCancel?: () => void;
  /** Whether this check asked for sources; the copy never claims a search that was not requested. */
  sourcesRequested?: boolean;
}

export function LoadingState({ onCancel, sourcesRequested = true }: LoadingStateProps) {
  const { copy, locale } = useLanguage();
  const stateCopy = resultStateCopy[locale];
  const prefersReducedMotion = useReducedMotion();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const intervalId = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, []);
  const pulseAnimation = prefersReducedMotion
    ? undefined
    : { opacity: [0.38, 0.72, 0.38] };
  const pulseTransition = {
    duration: 1.65,
    repeat: prefersReducedMotion ? 0 : Number.POSITIVE_INFINITY,
    ease: "easeInOut" as const,
  };

  return (
    // The start of a check is announced by a persistent live region in the
    // workspace; a region mounted already filled is not reliably announced.
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: prefersReducedMotion ? 0 : 0.3 }}
      className="w-full"
    >
      <div className="mt-4 flex min-h-[158px] items-center justify-between gap-4 rounded-[15px] border border-[#f0dfda] bg-[linear-gradient(112deg,#fff6f3_0%,#fbedeb_100%)] px-5 py-5 sm:px-6">
        <div className="max-w-[310px]">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/70 text-[#c84b43] shadow-[0_5px_14px_rgba(115,47,40,0.08)]">
              <ScanSearch size={22} strokeWidth={2} aria-hidden="true" />
            </span>
            <p className="text-[1.125rem] font-extrabold tracking-[-0.025em] text-ink sm:text-[1.3125rem]">
              {copy.loading.title}
            </p>
          </div>
          <p className="mt-3 text-[0.75rem] leading-[1.5] text-[#4f5b6e] sm:text-[0.8125rem]">
            {sourcesRequested ? stateCopy.loadingSources : stateCopy.loadingStyle}
          </p>
          <p className="mt-2 text-[0.75rem] tabular-nums text-[#4f5b6e]" aria-hidden="true" data-loading-elapsed>
            {stateCopy.elapsed(elapsed)}
          </p>
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="focus-ring mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#d9c9c4] bg-white/80 px-4 text-[0.8125rem] font-bold text-[#3d4658] transition-colors hover:bg-white"
            >
              <Square size={13} fill="currentColor" aria-hidden="true" />
              {stateCopy.stopWaiting}
            </button>
          ) : null}
        </div>

        <div className="relative grid h-24 w-24 shrink-0 place-items-center sm:h-28 sm:w-28" aria-hidden="true">
          <div className="absolute inset-0 rounded-full border-[9px] border-[#f2ceca]" />
          <motion.div
            className="absolute inset-0 rounded-full border-[9px] border-transparent border-r-[#d84a4c] border-t-[#d84a4c]"
            animate={{ rotate: prefersReducedMotion ? 38 : 398 }}
            transition={{
              duration: prefersReducedMotion ? 0 : 1.35,
              repeat: prefersReducedMotion ? 0 : Number.POSITIVE_INFINITY,
              ease: "linear",
            }}
          />
          <div className="h-3 w-3 rounded-full bg-[#d84a4c] shadow-[0_0_0_7px_rgba(216,74,76,0.10)]" />
        </div>
      </div>

      <div className="mt-4 flex items-start gap-3">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-[#e5efe3] text-[#3c7e50]">
          <ScanSearch size={17} strokeWidth={2} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 pt-1" aria-hidden="true">
          <motion.div className="h-3 w-28 rounded-full bg-[#dfe2df]" animate={pulseAnimation} transition={pulseTransition} />
          <div className="mt-3 grid gap-2.5">
            <motion.div className="h-2.5 w-full rounded-full bg-[#e5e2dc]" animate={pulseAnimation} transition={pulseTransition} />
            <motion.div className="h-2.5 w-[88%] rounded-full bg-[#e5e2dc]" animate={pulseAnimation} transition={{ ...pulseTransition, delay: 0.1 }} />
            <motion.div className="h-2.5 w-[67%] rounded-full bg-[#e5e2dc]" animate={pulseAnimation} transition={{ ...pulseTransition, delay: 0.2 }} />
          </div>
        </div>
      </div>

      <div className="mt-4 flex items-start gap-3 rounded-[13px] bg-[#e8effa] px-4 py-3.5 text-[#3c608e]">
        <Info size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p className="text-[0.6875rem] leading-[1.45] sm:text-xs">
          {copy.loading.wait}
        </p>
      </div>

    </motion.div>
  );
}
