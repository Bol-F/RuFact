"use client";

import Link from "next/link";
import { ArrowDown, ArrowLeft } from "lucide-react";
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
      <section aria-labelledby="model-page-heading" className="regional-model-intro pt-4 sm:pt-6" data-testid="model-page-intro">
        <Link href="/#analyzer" className="focus-ring inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-muted transition-colors hover:text-brand">
          <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
          {copy.back}
        </Link>
        <div className="regional-model-lead mx-auto max-w-4xl py-8 text-center sm:py-14">
          <h1 id="model-page-heading" className="font-serif text-[clamp(2rem,5vw,4rem)] leading-[1.12] font-semibold tracking-[-0.05em] text-balance text-ink">{copy.title}</h1>
          <p className="mx-auto mt-5 max-w-[730px] text-base leading-relaxed text-pretty text-muted sm:text-lg">{copy.intro}</p>
        </div>
        <nav aria-labelledby="model-page-heading" className="grid divide-y divide-line border-y border-ink/65 md:grid-cols-3 md:divide-x md:divide-y-0">
          {["verification", "model-quality", "english-quality"].map((id, index) => (
            <a key={id} href={`#${id}`} className="focus-ring group flex min-h-12 items-center gap-3 px-2 py-3 text-sm font-semibold hover:bg-surface md:px-5 md:py-5">
              <span aria-hidden="true" className="font-serif text-base text-brand">0{index + 1}</span>
              {copy.sections[index]}
              <ArrowDown size={16} className="ml-auto shrink-0 text-muted group-hover:text-brand" aria-hidden="true" />
            </a>
          ))}
        </nav>
      </section>
      <ModelSystemOverview />
      <ModelTransparency />
      <EnglishModelQuality />
      <ModelEvaluationDetails />
    </div>
  );
}
