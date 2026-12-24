"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { setPreview } from "../client/preview.ts";
import { decorationNames, holidayCopy } from "../copy/holiday-copy.ts";
import type { Decoration } from "../domain/holiday.ts";

/** Follows the admin from page to page while a decoration is being tried out. */
export function PreviewBar({ decoration }: { decoration: Decoration }) {
  const { locale } = useLanguage();
  const copy = holidayCopy[locale];
  const onPanel = usePathname() === "/admin/holidays";
  return (
    <div className="holiday-preview" role="region" aria-label={copy.preview(decorationNames[locale][decoration])}>
      <p>{copy.preview(decorationNames[locale][decoration])}</p>
      <Link className="focus-ring" href={onPanel ? "/" : "/admin/holidays"} prefetch={false}>{onPanel ? copy.home : copy.panel}</Link>
      <button type="button" className="focus-ring" onClick={() => setPreview(null)}>{copy.stop}</button>
    </div>
  );
}
