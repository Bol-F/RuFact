"use client";

import Link from "next/link";
import { useLanguage } from "./LanguageProvider";

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="12" fill="#2159bb"/>
      <path d="M9 19.5 16.5 27 31 12" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      <path d="M25 28 31 22" stroke="#a1d1ff" strokeWidth="4" strokeLinecap="round"/>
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
      <BrandMark className="h-7 w-7 shrink-0 sm:h-10 sm:w-10" />
      <span className="brand-name">RuFact</span>
    </Link>
  );
}
