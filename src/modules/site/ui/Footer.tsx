"use client";

import Link from "next/link";
import { profileCopy } from "#src/modules/profile/copy/profile-copy.ts";

import { Brand } from "./Brand.tsx";
import { useFeedback } from "#src/modules/feedback/ui/FeedbackProvider.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

export function Footer() {
  const { openFeedback } = useFeedback();
  const { locale, copy } = useLanguage();

  return (
    <footer className="site-footer content-gutter pb-3 pt-1 sm:pb-6 sm:pt-2">
      <div className="flex flex-col gap-5 border-t border-line py-8 text-ink lg:flex-row lg:items-start lg:justify-between">
        <div>
          <Brand />
          <p className="mt-2 text-xs leading-[1.5] text-muted">
            {copy.footer.tagline}
          </p>
          <p className="footer-independent">
            {{ uz: "RuFact — mustaqil loyiha, davlat xizmati emas.", ru: "RuFact — независимый проект, не государственный сервис.", en: "RuFact is an independent project, not a government service." }[locale]}
          </p>
        </div>
        <nav aria-label={copy.footer.navigation}>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-muted">
            <li><Link className="focus-ring rounded hover:text-ink" href="/profile">{profileCopy[locale].nav}</Link></li>
            <li>
              <Link className="focus-ring rounded hover:text-ink" href="/#analyzer">
                {copy.footer.check}
              </Link>
            </li>
            <li>
              <Link className="focus-ring rounded hover:text-ink" href="/model">
                {copy.navigation.model}
              </Link>
            </li>
            <li>
              <Link className="focus-ring rounded hover:text-ink" href="/support">
                {copy.support.nav}
              </Link>
            </li>
            <li><Link className="focus-ring rounded hover:text-ink" href="/#questions">{copy.navigation.faq}</Link></li>
            <li><Link className="focus-ring rounded hover:text-ink" href="/api-docs">API</Link></li>
            <li><Link className="focus-ring rounded hover:text-ink" href="/privacy">{copy.footer.privacy}</Link></li>
            <li>
              <button
                type="button"
                onClick={() => openFeedback({ source: "footer" })}
                className="focus-ring rounded hover:text-ink"
              >
                {copy.navigation.feedback}
              </button>
            </li>
          </ul>
        </nav>
      </div>
      <p className="footer-maker">
        {{ uz: "Loyiha muallifi", ru: "Автор проекта", en: "Made by" }[locale]}
        {/* The site serves pictures as they are, so next/image would only add its code to every page. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/bol-tag.webp" width={64} height={64} alt="Bol_" loading="lazy" decoding="async" />
      </p>
    </footer>
  );
}
