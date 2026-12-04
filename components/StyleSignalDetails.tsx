"use client";

import { ChevronDown, TextSearch } from "lucide-react";
import type { AnalysisResponse } from "@/lib/api";
import { verdictCopy } from "@/lib/verdict-copy";
import { styleSignalQuotes } from "@/lib/verdict-presentation";
import { useLanguage } from "./LanguageProvider";

interface StyleSignalDetailsProps {
  result: AnalysisResponse;
  analyzedText: string;
}

/**
 * The statistical classifier only rates wording. It is shown collapsed, in
 * neutral colours and without its score, so it cannot be read as a fact check.
 */
export function StyleSignalDetails({ result, analyzedText }: StyleSignalDetailsProps) {
  const { locale } = useLanguage();
  const text = verdictCopy[locale];
  const quotes = styleSignalQuotes(result, analyzedText);

  return (
    <details className="group mt-3 rounded-[12px] border border-[#d6dde5] bg-white/40" data-style-signal>
      <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-[11px] px-3 text-[#29465f] marker:hidden">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#e4e9ee] text-[#4a5f73]">
          <TextSearch size={15} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-[0.8125rem] font-bold">{text.styleSummary}</span>
        <ChevronDown className="shrink-0 transition-transform group-open:rotate-180" size={17} aria-hidden="true" />
      </summary>
      <div className="grid gap-2 border-t border-[#d6dde5] px-4 py-3 text-[0.8125rem] leading-[1.55] text-[#4f5d6e]">
        <p>{result.label === "FAKE" ? text.styleFake : text.styleReal}</p>
        <p>{text.styleLimit}</p>
        {quotes.length ? (
          <>
            <h4 className="mt-1 text-[0.8125rem] font-bold text-[#29465f]">{text.styleSignals}</h4>
            <ul className="grid gap-1.5">
              {quotes.map(quote => (
                <li key={quote} className="min-w-0 border-l-2 border-[#b8c3cf] pl-2.5 text-[0.8125rem] italic text-[#4f5d6e] [overflow-wrap:anywhere]">
                  «{quote}»
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </details>
  );
}
