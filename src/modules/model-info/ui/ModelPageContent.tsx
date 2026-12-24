"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EnglishModelQuality } from "./EnglishModelQuality.tsx";
import { ModelEvaluationDetails } from "./ModelEvaluationDetails.tsx";
import { ModelSystemOverview } from "./ModelSystemOverview.tsx";
import { ModelTransparency } from "./ModelTransparency.tsx";
import { ModelUzbek } from "./ModelUzbek.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const translations = {
  uz: {
    sections: ["Tekshiruv usullari", "O‘zbek tili", "Rus tili modeli", "Ingliz tili modeli"],
    back: "Matn tekshiruviga qaytish",
    title: "RuFact tekshiruv tizimi haqida",
    intro: "RuFact da’volarni internet manbalari bilan solishtiradi va aniqlangan ziddiyatlarni tushuntiradi. Uchala tildagi matn ham Tavily va Gemini orqali bir xil qoidalar bo‘yicha tekshiriladi; faqat tenglik yoki rasmiy valyuta kursidan iborat matnlar bundan mustasno. Rus va ingliz tillari uchun matn uslubini baholaydigan alohida statistik modellar ham bor, lekin sayt va botdagi tekshiruvlar ulardan foydalanmaydi; bu yerda ularning sinov natijalari ma’lumot uchun berilgan. AI chat faqat RuFact’dan foydalanishga yordam beradi, faktlarni tekshirmaydi.",
  },
  ru: {
    sections: ["Способы проверки", "Узбекский язык", "Русская модель", "Английская модель"],
    back: "К проверке текста",
    title: "О системе проверки RuFact",
    intro: "RuFact сопоставляет утверждения с интернет-источниками и объясняет найденные противоречия. Тексты на всех трёх языках проверяются через Tavily и Gemini по одним правилам; исключение — тексты, в которых есть только равенство или официальный курс валюты. Для русского и английского есть и отдельные статистические модели стиля, но проверки на сайте и в боте их не используют; результаты их испытаний приведены здесь для справки. AI-чат лишь помогает пользоваться RuFact и не проверяет факты.",
  },
  en: {
    sections: ["Verification methods", "Uzbek language", "Russian model", "English model"],
    back: "Back to text checking",
    title: "About the RuFact verification system",
    intro: "RuFact compares claims with internet sources and explains detected contradictions. Texts in all three languages are checked through Tavily and Gemini by the same rules, except a text that is only an equation or an official exchange rate. There are also separate statistical models of writing style for Russian and English, but checks on the site and in the bot do not use them; their test results are shown here for information. The AI chat only helps you use RuFact; it does not check facts.",
  },
} as const;

export function ModelPageContent() {
  const { locale } = useLanguage();
  const copy = translations[locale];

  return (
    <div className="content-gutter wrap-anywhere">
      <section aria-labelledby="model-page-heading" className="page-band regional-model-intro grid gap-5" data-testid="model-page-intro">
        <Link href="/#analyzer" className="focus-ring inline-flex min-h-11 w-fit items-center gap-2 rounded-sm text-sm font-semibold text-muted transition-colors hover:text-brand">
          <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
          {copy.back}
        </Link>
        <div className="regional-model-lead max-w-3xl">
          <h1 id="model-page-heading" className="text-[clamp(2rem,4vw,3.125rem)] leading-[1.1] font-bold tracking-[-0.045em] text-balance text-ink">{copy.title}</h1>
          <p className="mt-4 max-w-[670px] text-base leading-relaxed text-pretty text-muted">{copy.intro}</p>
        </div>
        <nav aria-labelledby="model-page-heading" className="model-tabs">
          {["verification", "uzbek-check", "model-quality", "english-quality"].map((id, index) => (
            <a key={id} href={`#${id}`} className="focus-ring">
              {copy.sections[index]}
            </a>
          ))}
          <Link href="/api-docs" className="focus-ring">API</Link>
        </nav>
      </section>
      <ModelSystemOverview />
      <ModelUzbek />
      <ModelTransparency />
      <EnglishModelQuality />
      <ModelEvaluationDetails />
    </div>
  );
}
