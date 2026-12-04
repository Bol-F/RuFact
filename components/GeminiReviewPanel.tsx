import { ExternalLink, SearchCheck } from "lucide-react";

import { claimExplanationCopy } from "@/lib/claim-copy";
import { safeSourceHref } from "@/lib/claim-evidence";
import type { GeminiReview } from "@/lib/gemini-review";
import { verdictCopy } from "@/lib/verdict-copy";
import { ClaimExplanation } from "./ClaimExplanation";
import { GeminiClaimsPanel } from "./GeminiClaimsPanel";
import { useLanguage } from "./LanguageProvider";

interface GeminiReviewPanelProps {
  review: Extract<GeminiReview, { status: "complete" }>;
}

export function GeminiReviewPanel({ review }: GeminiReviewPanelProps) {
  const { locale } = useLanguage();
  const labels = locale === "uz"
    ? { aria: "Manbalar bo‘yicha tekshiruv", sources: "Topilgan manbalar", sourcesAria: "Topilgan manbalar" }
    : locale === "en"
      ? { aria: "Source check", sources: "Sources found", sourcesAria: "Sources found" }
      : { aria: "Проверка по источникам", sources: "Найденные источники", sourcesAria: "Найденные источники" };
  const contradictedClaim = review.claims.find(
    (claim) => claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED",
  );
  const safeSources = review.sources.filter((source) => safeSourceHref(source));

  return (
    <section
      aria-label={labels.aria}
      className="mt-3 rounded-[13px] border border-[#d6dde5] bg-[#f5f7f9] px-3 py-3 sm:px-4 sm:py-3.5"
      data-source-review
    >
      <div className="min-w-0 [&>*:first-child]:mt-0">
          {review.coverage === "partial" ? (
            <p
              className="mt-3 rounded-lg border border-[#ead8ba] bg-[#fff8eb] px-3 py-2 text-xs leading-relaxed text-[#76552b]"
              data-testid="claim-partial-coverage"
            >
              {claimExplanationCopy[locale].partialCoverage}
            </p>
          ) : null}

          {contradictedClaim ? (
            <section
              aria-label={claimExplanationCopy[locale].highlight}
              className="mt-3 min-w-0 rounded-[11px] border border-[#edcdc8] bg-[#fff8f6] p-3"
              data-testid="claim-correction-highlight"
            >
              <h4 className="text-sm leading-relaxed font-extrabold text-[#9d3940]">
                {claimExplanationCopy[locale].highlight}
              </h4>
              <ClaimExplanation
                claim={contradictedClaim}
                sources={review.sources}
                locale={locale}
              />
            </section>
          ) : null}

          <p className="mt-3 text-[0.6875rem] leading-[1.55] text-[#5c7082]">
            {review.explanation}
          </p>

          {review.warningSigns.length ? (
            <ul className="mt-2.5 space-y-1.5">
              {review.warningSigns.map((sign, index) => (
                <li
                  key={`${index}-${sign}`}
                  className="flex gap-2 text-[0.65625rem] leading-[1.45] text-[#627383]"
                >
                  <span className="mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#6f8fa9]" />
                  <span>{sign}</span>
                </li>
              ))}
            </ul>
          ) : null}

          <GeminiClaimsPanel
            claims={review.claims}
            sources={review.sources}
            highlightedClaimId={contradictedClaim?.id}
          />

          <details open className="group mt-3 overflow-hidden rounded-[11px] border border-[#cbd8e2]/90 bg-white/55">
            <summary className="focus-ring flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-[10px] px-3 text-[#294a65] marker:hidden">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#dce9f2] text-[#356783]">
                <SearchCheck size={15} strokeWidth={2} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-[0.71875rem] font-extrabold">
                {labels.sources}
              </span>
              <span className="rounded-md bg-white/80 px-2 py-0.5 text-[0.5625rem] font-bold tabular-nums text-[#60768a]">
                {safeSources.length}
              </span>
            </summary>
            <ul
              aria-label={labels.sourcesAria}
              className="grid gap-2 border-t border-[#cbd8e2]/80 px-3 py-3"
            >
              {safeSources.map((source, index) => (
                <li key={source.id}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-ring flex min-h-9 items-start gap-2 rounded-lg px-2 py-1.5 text-[0.625rem] font-bold leading-[1.4] text-[#315d7b] transition-colors hover:bg-white"
                  >
                    <span className="mt-0.5 text-[0.5625rem] tabular-nums text-[#8293a1]">
                      {index + 1}.
                    </span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{source.title}</span>
                    <ExternalLink className="mt-0.5 shrink-0" size={12} aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </details>

          <p className="mt-3 border-t border-[#cbd8e2]/80 pt-2 text-[0.6875rem] leading-[1.5] text-[#5f6f7f]" data-method-note>
            {verdictCopy[locale].methodNote}
          </p>
      </div>
    </section>
  );
}
