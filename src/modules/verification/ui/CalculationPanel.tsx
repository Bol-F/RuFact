import { Calculator } from "lucide-react";
import type { AnalysisResponse } from "../client/analyze-text.ts";
import { verdictCopy } from "../copy/verdict-copy.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

/** Mathematical equality is checked by a bounded exact parser, not a text model. */
export function CalculationPanel({ result }: { result: AnalysisResponse }) {
  const { locale, copy } = useLanguage();
  const calculation = result.calculation;
  if (!calculation) return null;

  const text = verdictCopy[locale];
  const reason = locale === "ru"
    ? calculation.correct
      ? `Обе части равны ${calculation.leftValue}. Равенство верно.`
      : `Левая часть равна ${calculation.leftValue}, а правая — ${calculation.rightValue}. Они не равны.`
    : locale === "uz"
      ? calculation.correct
        ? `Ikkala tomon ham ${calculation.leftValue} ga teng. Tenglik to‘g‘ri.`
        : `Chap tomon ${calculation.leftValue}, o‘ng tomon esa ${calculation.rightValue} ga teng. Ular teng emas.`
      : calculation.correct
        ? `Both sides evaluate to ${calculation.leftValue}. The equation is correct.`
        : `The left side evaluates to ${calculation.leftValue}; the right side evaluates to ${calculation.rightValue}. They are not equal.`;

  return (
    <section
      id="result-explanation"
      aria-labelledby="calculation-title"
      data-testid="calculation-panel"
      className="mt-4 min-w-0 rounded-[12px] bg-sunken px-3.5 py-4 sm:px-5 sm:py-5"
    >
      <h3 id="calculation-title" className="flex items-center gap-2 text-[0.9375rem] font-semibold text-ink">
        <Calculator size={16} className="shrink-0 text-muted" aria-hidden="true" />
        {copy.result.why}
      </h3>
      <dl className="mt-3 min-w-0">
        <dt className="text-[0.8125rem] font-semibold text-muted">{text.originalEquation}</dt>
        <dd data-testid="calculation-original" className="mt-1 break-all rounded-[8px] bg-surface px-3 py-2 font-mono text-[0.9375rem] text-ink">
          {calculation.expression}
        </dd>
      </dl>
      <p data-testid="calculation-reason" className="mt-3 max-w-[64ch] break-words text-[0.875rem] leading-relaxed text-ink">
        {reason}
      </p>
      {calculation.correction ? (
        <dl className="mt-3 min-w-0 rounded-[8px] bg-supported-soft px-3 py-2.5">
          <dt className="text-[0.8125rem] font-semibold text-supported">{text.correctEquation}</dt>
          <dd data-testid="calculation-correction" className="mt-0.5 break-all font-mono text-[0.9375rem] font-semibold text-ink">
            {calculation.correction}
          </dd>
        </dl>
      ) : null}
    </section>
  );
}
