import { ExternalLink, TextQuote } from "lucide-react";
import type { CheckResultCopy } from "../../copy/check-result-copy.ts";
import type { GeminiSource } from "../../domain/source-review.ts";
import { quoteLink, sourceDomain } from "../view-model/source-link.ts";

interface SourceCardProps {
  source: GeminiSource;
  quote: string;
  copy: CheckResultCopy;
}

/**
 * One quoted passage. The server keeps a passage only when it occurs in the
 * page text that the search returned, so the note says exactly that and no
 * more: it is provenance, not proof that the passage settles the claim.
 */
export function SourceCard({ source, quote, copy }: SourceCardProps) {
  const domain = sourceDomain(source);
  const href = quoteLink(source, quote);
  if (!domain || !href) return null;
  return (
    <figure className="min-w-0 rounded-[10px] bg-sunken p-3.5 sm:p-4" data-source-card>
      <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[0.8125rem] leading-snug">
        <span className="font-semibold text-ink [overflow-wrap:anywhere]">{domain}</span>
        <span className="min-w-0 text-muted [overflow-wrap:anywhere]">{source.title}</span>
      </p>
      <blockquote cite={source.url} className="mt-2.5 font-serif text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
        «{quote}»
      </blockquote>
      <figcaption className="mt-2.5 grid gap-1 text-[0.8125rem] leading-snug text-muted">
        <span className="inline-flex items-start gap-1.5"><TextQuote size={13} className="mt-px shrink-0" aria-hidden="true" />{copy.quoteFound}</span>
        <span>{copy.dateUnknown}</span>
      </figcaption>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="focus-ring mt-1.5 inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-md text-[0.8125rem] font-semibold text-brand underline decoration-brand/40 underline-offset-2 hover:decoration-brand"
      >
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {copy.openQuote(domain)}
          <span className="sr-only">: {source.title} {copy.newTab}</span>
        </span>
        <ExternalLink size={13} className="shrink-0" aria-hidden="true" />
      </a>
    </figure>
  );
}
