"use client";

import { useLanguage } from "./LanguageProvider";

const headlines = {
  uz: ["Matnni", "tekshiring"],
  ru: ["Проверьте", "текст"],
  en: ["Check the", "facts"],
};

export function Hero() {
  const { locale } = useLanguage();
  const [start, accent] = headlines[locale];
  return (
    <section
      className={`site-hero hero-copy${locale !== "ru" ? " regional-hero" : ""}`}
      data-region={{ uz: "uzbekistan", ru: "russia", en: "united-kingdom" }[locale]}
      aria-labelledby="hero-heading"
    >
      <h1 id="hero-heading" className="hero-heading font-serif">
        {start} <em className="hero-title-accent">{accent}</em>
      </h1>
      <p>{{
        uz: "Yangilik, post yoki maqoladagi da’volarni tekshiring va natijani manbalar bilan solishtiring.",
        en: "Check claims in a news story, post or article and compare the results with your sources.",
        ru: "Проверьте утверждения из новости, поста или статьи и сравните результат с источниками.",
      }[locale]}</p>
    </section>
  );
}
