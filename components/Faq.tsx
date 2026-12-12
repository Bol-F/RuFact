"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useLanguage } from "./LanguageProvider";

export function Faq() {
  const { copy } = useLanguage();
  return (
    <div className="home-guide content-gutter">
      <section id="how-it-works" aria-labelledby="guide-title">
        <h2 id="guide-title">{copy.navigation.how}</h2>
        <div>
          <p>{copy.hero.desktopDescription}</p>
          <Link href="/model" className="focus-ring guide-link">{copy.navigation.model} <span aria-hidden="true">→</span></Link>
        </div>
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
