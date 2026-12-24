"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import type { PrivacyText } from "../copy/privacy-texts.ts";
import { TakeAgreementBack } from "./TakeAgreementBack.tsx";

export function PrivacyContent({ texts }: { texts: Record<AppLocale, PrivacyText> }) {
  const { locale } = useLanguage();
  const text = texts[locale];
  return (
    <div className="content-gutter privacy-page">
      <div className="page-band">
        <Link href="/" className="focus-ring"><ArrowLeft size={17} aria-hidden="true" />{accountCopy[locale].back}</Link>
        <h1>{text.title}</h1>
        <p>{text.intro}</p>
      </div>
      <nav aria-label={text.contents}>
        <ul>{text.sections.map(({ id, title }) => <li key={id}><a className="focus-ring" href={`#${id}`}>{title}</a></li>)}</ul>
      </nav>
      <div className="privacy-text">
        {text.sections.map(({ id, title, text: paragraphs, rows, after, links }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`}>
            <h2 id={`${id}-title`}>{title}</h2>
            {paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            {rows ? <dl>{rows.map(([what, detail]) => <div key={what}><dt>{what}</dt><dd>{detail}</dd></div>)}</dl> : null}
            {after?.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
            {links ? <ul>{links.map(link => (
              <li key={link.href}>{link.href.startsWith("https:")
                ? <a className="focus-ring" href={link.href} target="_blank" rel="noopener noreferrer">{link.text}</a>
                : <a className="focus-ring" href={link.href}>{link.text}</a>}</li>
            ))}</ul> : null}
            {id === "delete" ? <TakeAgreementBack /> : null}
          </section>
        ))}
      </div>
    </div>
  );
}
