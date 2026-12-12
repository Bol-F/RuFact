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
      <div className="hero-content">
        <h1 id="hero-heading" className="hero-heading">
          {start} <span className="hero-title-accent">{accent}</span>
        </h1>
        <p>{{
          uz: "Yangilik, maqola yoki ijtimoiy tarmoqdagi postni kiriting. RuFact undagi da’volarni tahlil qilishga yordam beradi.",
          en: "Paste a news story, article or social post. RuFact helps you assess the claims it makes.",
          ru: "Вставьте новость, статью или пост из соцсетей. RuFact поможет проверить утверждения из текста.",
        }[locale]}</p>
      </div>
      <div className="review-illustration" aria-hidden="true" />
    </section>
  );
}
