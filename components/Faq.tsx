"use client";

import { Plus } from "lucide-react";
import { HeroArtwork } from "./HeroArtwork";
import { useLanguage } from "./LanguageProvider";

export function Faq() {
  const { locale, copy } = useLanguage();
  return (
    <div className="home-guide content-gutter">
      <section id="how-it-works" aria-labelledby="guide-title">
        <div>
          <h2 id="guide-title" className="font-serif">{copy.navigation.how}</h2>
          <p>{copy.hero.desktopDescription}</p>
        </div>
        <HeroArtwork locale={locale} />
      </section>
      <section id="questions" className="site-faq" aria-labelledby="faq-title">
        <div>
          <h2 id="faq-title" className="font-serif">{copy.faq.title}</h2>
          <p>{copy.faq.intro}</p>
        </div>
        <div className="divide-y divide-line border-y border-line">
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
