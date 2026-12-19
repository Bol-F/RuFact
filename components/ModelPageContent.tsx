"use client";

import Link from "next/link";
import { ArrowLeft, BookOpen, Braces, Languages } from "lucide-react";
import { EnglishModelQuality } from "./EnglishModelQuality";
import { ModelEvaluationDetails } from "./ModelEvaluationDetails";
import { ModelSystemOverview } from "./ModelSystemOverview";
import { ModelTransparency } from "./ModelTransparency";
import { useLanguage } from "./LanguageProvider";

const translations = {
  uz: {
    sections: ["Tekshiruv usullari", "Rus tili modeli", "Ingliz tili modeli"],
    back: "Matn tekshiruviga qaytish",
    title: "RuFact tekshiruv tizimi haqida",
    intro: "RuFact da’volarni internet manbalari bilan solishtiradi va aniqlangan ziddiyatlarni tushuntiradi. Rus va ingliz tillarida alohida statistik modellar qo‘shimcha signal beradi; o‘zbekcha matn bevosita Tavily va Gemini orqali tekshiriladi.",
  },
  ru: {
    sections: ["Способы проверки", "Русская модель", "Английская модель"],
    back: "К проверке текста",
    title: "О системе проверки RuFact",
    intro: "RuFact сопоставляет утверждения с интернет-источниками и объясняет найденные противоречия. Отдельные русская и английская статистические модели дают дополнительный сигнал; узбекский текст проверяется напрямую через Tavily и Gemini.",
  },
  en: {
    sections: ["Verification methods", "Russian model", "English model"],
    back: "Back to text checking",
    title: "About the RuFact verification system",
    intro: "RuFact compares claims with internet sources and explains detected contradictions. Separate Russian and English statistical models provide an additional signal; Uzbek text is checked directly through Tavily and Gemini.",
  },
} as const;

export function ModelPageContent() {
  const { locale } = useLanguage();
  const copy = translations[locale];

  return (
    <div className="content-gutter wrap-anywhere">
      <section aria-labelledby="model-page-heading" className="regional-model-intro grid gap-5 py-6 sm:py-9" data-testid="model-page-intro">
        <Link href="/#analyzer" className="focus-ring inline-flex min-h-11 w-fit items-center gap-2 rounded-sm text-sm font-semibold text-muted transition-colors hover:text-brand">
          <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
          {copy.back}
        </Link>
        <div className="regional-model-lead max-w-3xl">
          <h1 id="model-page-heading" className="text-[clamp(2rem,4vw,3.125rem)] leading-[1.1] font-bold tracking-[-0.045em] text-balance text-ink">{copy.title}</h1>
          <p className="mt-4 max-w-[670px] text-base leading-relaxed text-pretty text-muted">{copy.intro}</p>
        </div>
        <nav aria-labelledby="model-page-heading" className="model-tabs">
          {[{id: "verification", icon: BookOpen}, {id: "model-quality", icon: Languages}, {id: "english-quality", icon: Languages}].map(({id, icon: Icon}, index) => (
            <a key={id} href={`#${id}`} className="focus-ring">
              <Icon aria-hidden="true" className="shrink-0 text-brand" size={18} />
              {copy.sections[index]}
            </a>
          ))}
          <Link href="/api-docs" className="focus-ring"><Braces aria-hidden="true" className="shrink-0 text-brand" size={18} />API</Link>
        </nav>
      </section>
      <ModelSystemOverview />
      <ModelTransparency />
      <EnglishModelQuality />
      <ModelEvaluationDetails />
    </div>
  );
}
