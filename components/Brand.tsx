"use client";

import Link from "next/link";
import { useLanguage } from "./LanguageProvider";

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <polygon fill="var(--brand)" points="20,0 24.5,3.2 30,2.7 32.3,7.7 37.3,10 36.8,15.5 40,20 36.8,24.5 37.3,30 32.3,32.3 30,37.3 24.5,36.8 20,40 15.5,36.8 10,37.3 7.7,32.3 2.7,30 3.2,24.5 0,20 3.2,15.5 2.7,10 7.7,7.7 10,2.7 15.5,3.2" />
      <path d="m11.5 20 5.4 5.5L29 13.7" stroke="var(--brand-ink)" strokeWidth="3.7" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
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
      <BrandMark className="h-7 w-7 shrink-0 sm:h-9 sm:w-9" />
      <span className="brand-name">RuFact</span>
    </Link>
  );
}
