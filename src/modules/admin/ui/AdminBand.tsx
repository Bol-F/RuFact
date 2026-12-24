"use client";

import { ArrowLeft } from "lucide-react";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { accountsCopy } from "../copy/accounts-copy.ts";

/** Top of every page of the panel. Plain links: each page is loaded afresh and nothing is fetched in advance. */
export function AdminBand({ back, title, intro, section }: { back: { href: string; text: string }; title: string; intro?: string; section: "holidays" | "accounts" }) {
  const { locale } = useLanguage();
  const copy = accountsCopy[locale];
  return (
    <div className="page-band page-band--overlap">
      <a className="focus-ring" href={back.href}><ArrowLeft size={15} aria-hidden="true" />{back.text}</a>
      <h1>{title}</h1>
      {intro ? <p>{intro}</p> : null}
      <nav className="admin-nav" aria-label={copy.sections}>
        {(["holidays", "accounts"] as const).map(name => (
          <a key={name} className="focus-ring" href={name === "holidays" ? "/admin" : "/admin/accounts"} aria-current={name === section ? "true" : undefined}>{copy[name]}</a>
        ))}
      </nav>
    </div>
  );
}
