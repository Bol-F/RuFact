"use client";

import { ChevronDown, TextSearch } from "lucide-react";
import type { AnalysisResponse } from "../client/analyze-text.ts";
import { verdictCopy } from "../copy/verdict-copy.ts";
import { styleSignalQuotes } from "./view-model/verdict-presentation.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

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
    <details className="group mt-4 rounded-[10px] border border-line bg-surface" data-style-signal>
      <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[10px] px-3.5 text-[0.875rem] font-semibold text-ink marker:hidden">
        <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-200 group-open:rotate-180" />
        <TextSearch size={15} strokeWidth={2} aria-hidden="true" className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">{text.styleSummary}</span>
      </summary>
      <div className="grid gap-2 border-t border-line px-3.5 py-3 text-[0.8125rem] leading-relaxed text-muted">
        <p>{result.label === "FAKE" ? text.styleFake : text.styleReal}</p>
        <p>{text.styleLimit}</p>
        {quotes.length ? (
          <>
            <h4 className="mt-1 text-[0.8125rem] font-semibold text-ink">{text.styleSignals}</h4>
            <ul className="grid gap-1.5">
              {quotes.map(quote => (
                <li key={quote} className="min-w-0 border-l-2 border-line pl-2.5 font-serif text-[0.875rem] text-ink [overflow-wrap:anywhere]">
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
