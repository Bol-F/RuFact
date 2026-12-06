"use client";

import Link from "next/link";
import { useLanguage } from "./LanguageProvider";

/**
 * The original RuFact emblem: a navy and an orange leaf. In the dark theme the
 * navy leaf turns cream, as on the app icon, so it stays visible.
 */
export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <span className={`relative block ${className}`} aria-hidden="true">
      <span className="absolute left-0 top-1 h-[22px] w-3 rotate-[13deg] rounded-[70%_35%_68%_32%] bg-[color:light-dark(#113656,#f7f2e8)] sm:h-[25px] sm:w-3.5" />
      <span className="absolute bottom-0 right-0 h-[22px] w-3 rotate-[32deg] rounded-[35%_70%_32%_68%] bg-[#e27a42] sm:h-[25px] sm:w-3.5" />
    </span>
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
