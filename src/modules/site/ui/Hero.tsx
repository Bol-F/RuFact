"use client";

import { GirihStar } from "#src/shared/ui/GirihStar.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { SignInButton } from "#src/modules/account/ui/SignInButton.tsx";

const headlines = {
  uz: "Matnni tekshiring",
  ru: "Проверьте текст",
  en: "Check the facts",
};

const ledes = {
  uz: "Yangilik, maqola yoki postni kiriting. O‘zbek, rus va ingliz tillarida tekshirishingiz mumkin.",
  en: "Paste an article, a post or a claim in Uzbek, Russian or English.",
  ru: "Вставьте новость, статью или пост на узбекском, русском или английском языке.",
};

export function Hero() {
  const { locale } = useLanguage();
  return (
    <section
      className="site-hero hero-copy"
      aria-labelledby="hero-heading"
    >
      <div className="hero-content">
        <h1 id="hero-heading" className="hero-heading">
          {headlines[locale]}
        </h1>
        <p>{ledes[locale]}</p>
        <SignInButton long picture={false} className="header-signin hero-signin" />
      </div>
      <GirihStar className="hero-emblem girih-outline" ring />
    </section>
  );
}
