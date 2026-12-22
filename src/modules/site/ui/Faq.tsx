"use client";

import { Plus } from "lucide-react";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

export function Faq() {
  const { copy } = useLanguage();
  return (
    <section id="questions" className="site-faq content-gutter" aria-labelledby="faq-title">
      <div className="page-band page-band--overlap">
        <h2 id="faq-title" className="font-serif">{copy.faq.title}</h2>
        <p>{copy.faq.intro}</p>
      </div>
      <div className="faq-sheet divide-y divide-line">
        {/* Keyed by position: every language has the same questions, so an open one stays open when the language changes. */}
        {copy.faq.items.map((item, index) => (
          <details key={index} className="group">
            <summary className="focus-ring">
              {item.question}
              <Plus size={20} aria-hidden="true" />
            </summary>
            <p>{item.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
