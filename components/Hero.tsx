"use client";

import { FileSearch, ScrollText, TextCursorInput } from "lucide-react";
import { useLanguage } from "./LanguageProvider";
import { SignInButton } from "./SignInButton";

// The three things that really happen: the text is sent, sources are searched, the verdict is shown with links.
const steps = {
  uz: [["Matnni kiriting", "Yangilik, post yoki da’vo"], ["Manbalar qidiriladi", "Internetdan sahifalar topiladi"], ["Natijani tekshiring", "Xulosa va manba havolalari"]],
  ru: [["Вставьте текст", "Новость, пост или утверждение"], ["Ищем источники", "Находим страницы в интернете"], ["Проверьте итог", "Вывод и ссылки на источники"]],
  en: [["Paste the text", "News, a post or a claim"], ["Sources are searched", "Pages are found on the web"], ["Read the result", "A verdict with source links"]],
};
const stepIcons = [TextCursorInput, FileSearch, ScrollText];

const headlines = {
  uz: "Matnni tekshiring",
  ru: "Проверьте текст",
  en: "Check the facts",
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
        <p>{{
          uz: "Yangilik, maqola yoki postni kiriting. O‘zbek, rus va ingliz tillarida tekshirishingiz mumkin.",
          en: "Paste an article, a post or a claim in Uzbek, Russian or English.",
          ru: "Вставьте новость, статью или пост на узбекском, русском или английском языке.",
        }[locale]}</p>
        <SignInButton long picture={false} className="header-signin hero-signin xl:hidden" />
      </div>
      <ol className="hero-steps">
        {steps[locale].map(([title, text], index) => {
          const Icon = stepIcons[index];
          return (
            <li key={title}>
              <span className="hero-step-icon" aria-hidden="true"><Icon size={20} /></span>
              <span><strong>{title}</strong><span>{text}</span></span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
