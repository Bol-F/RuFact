"use client";

import { Plus } from "lucide-react";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

export function Faq() {
  const { copy } = useLanguage();
  return (
    <div className="home-guide faq-page content-gutter">
      <section id="questions" className="site-faq" aria-labelledby="faq-title">
        <div className="page-band page-band--overlap">
          <h1 id="faq-title" className="font-serif">{copy.faq.title}</h1>
          <p>{copy.faq.intro}</p>
        </div>
        <div className="faq-sheet divide-y divide-line">
          {copy.faq.items.map((item) => (
            <details key={item.question} className="group">
              <summary className="focus-ring">
                {item.question}
                <Plus size={20} aria-hidden="true" />
              </summary>
              <p>{item.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
