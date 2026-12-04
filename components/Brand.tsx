"use client";

import Link from "next/link";
import { useLanguage } from "./LanguageProvider";

/**
 * The mark is a proofreader's correction: a line of text with a wavy line
 * under it, the sign an editor uses to flag a statement for checking.
 */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="27" height="27" rx="7" fill="var(--brand)" />
      <path d="M7.5 10.5h13" stroke="var(--brand-ink)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M7.5 18.5q1.625-2.6 3.25 0t3.25 0t3.25 0t3.25 0" fill="none" stroke="var(--brand-ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand() {
  const { locale } = useLanguage();
  const homeLabel = { uz: "RuFact — bosh sahifa", ru: "RuFact — на главную", en: "RuFact — home" }[locale];
  return (
    <Link
      href="/"
      aria-label={homeLabel}
      className="brand focus-ring inline-flex min-h-11 items-center gap-2.5 rounded-lg text-ink no-underline"
    >
      <BrandMark className="h-7 w-7 shrink-0 sm:h-8 sm:w-8" />
      <span className="text-[1.375rem] font-semibold tracking-[-0.02em] sm:text-[1.5rem]">RuFact</span>
    </Link>
  );
}
