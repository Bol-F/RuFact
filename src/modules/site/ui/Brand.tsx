"use client";

import Link from "next/link";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <circle cx="32" cy="32" r="32" style={{ fill: "var(--brand-mark, #1c4f9c)" }} />
      <path d="M15 36c0-9 4-15 12-18l2 5c-4 2-6 4-6 7h6v13H15zM35 36c0-9 4-15 12-18l2 5c-4 2-6 4-6 7h6v13H35z" fill="#fff" />
      <rect x="15" y="48" width="34" height="4" fill="#fff" />
    </svg>
  );
}

export function Brand() {
  const { locale } = useLanguage();
  const tagline = { uz: "Matn va manbalarni tekshirish", ru: "Проверка текстов и источников", en: "Text and source checking" }[locale];
  return (
    <Link
      href="/"
      className="brand focus-ring inline-flex min-h-11 items-center gap-2.5 rounded-lg text-ink no-underline"
    >
      <BrandMark className="h-7 w-7 shrink-0 sm:h-10 sm:w-10" />
      <span className="brand-text">
        <span className="brand-name">RuFact</span>
        <span className="brand-tagline">{tagline}</span>
      </span>
    </Link>
  );
}
