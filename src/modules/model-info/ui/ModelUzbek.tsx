"use client";

import { Search } from "lucide-react";
import { UZBEK_PREFERRED_DOMAINS } from "@/lib/uzbek-domains";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const translations = {
  uz: {
    eyebrow: "O‘zbekcha tekshiruv", title: "O‘zbek tili uchun statistik model yo‘q: faqat manbalar",
    intro: "Lotin yoki kirill yozuvidagi o‘zbekcha matn statistik modeldan o‘tmaydi. U to‘g‘ridan-to‘g‘ri manbalar bo‘yicha tekshiriladi: avval Tavily internetdan sahifalar topadi, keyin Gemini ularni matndagi da’volar bilan solishtiradi.",
    stepsTitle: "Qadamlar",
    steps: [
      "Qidiruv o‘zbek saytlarini oldinga qo‘yadi (quyidagi ro‘yxat), lekin butun internetdan ham qidiradi. Ro‘yxat «ishonchli manbalar» degani emas, faqat saralash afzalligi.",
      "Gemini har bir asosiy da’vo uchun topilgan sahifadan aniq iqtibos keltirishi shart. Iqtibos sahifada borligini dastur o‘zi tekshiradi.",
      "«Manbalarga zid» natijasidan oldin alohida baholash modeli manbalar aynan shu da’vo haqida ekanini tekshiradi.",
      "Dalil topilmasa natija «ishonchsiz» bo‘ladi: manba topilmasligi yolg‘on degani emas.",
    ],
    domains: "Oldinga qo‘yiladigan saytlar", alphabets: "Qo‘llab-quvvatlanadi: lotin va kirill yozuvi. Arab yozuvi qo‘llab-quvvatlanmaydi.",
    resultTitle: "Hozirgi sifat (2026-yil 21-dekabr)", result: "49 ta da’voning 26 tasiga to‘g‘ri javob berildi (53%). Asosiy sabab xato emas, balki qidiruv ko‘pincha kerakli sahifani topa olmasligi: u holda javob «ishonchsiz». Tekshiruv hali yangi, alohida to‘plamda sinalmagan.",
    notUsed: "Sinab ko‘rilgan, lekin saytda ishlatilmaydigan narsalar: o‘zbekcha uslub modeli (taxminan 67% aniqlik) va o‘zbekcha Vikipediya qidiruvi (sezilarli foyda bermadi).",
  },
  ru: {
    eyebrow: "Проверка на узбекском", title: "Для узбекского нет статистической модели: только источники",
    intro: "Узбекский текст (латиница или кириллица) не проходит через статистическую модель. Он проверяется прямо по источникам: сначала Tavily находит страницы в интернете, затем Gemini сопоставляет их с утверждениями из текста.",
    stepsTitle: "Шаги",
    steps: [
      "Поиск ставит узбекские сайты выше (список ниже), но ищет и по всему интернету. Список — не «надёжные источники», а только предпочтение при сортировке.",
      "Gemini обязан привести для каждого основного утверждения точную цитату со страницы. Есть ли цитата на странице, проверяет сама программа.",
      "Перед результатом «противоречит источникам» отдельная оценочная модель проверяет, что источники говорят именно об этом утверждении.",
      "Если доказательств нет, результат «не уверен»: отсутствие источника не доказывает ложность.",
    ],
    domains: "Сайты, которые поиск ставит выше", alphabets: "Поддерживаются латиница и кириллица. Арабская графика не поддерживается.",
    resultTitle: "Текущее качество (21 декабря 2026)", result: "Верный ответ получен на 26 из 49 утверждений (53%). Главная причина не ошибки, а то, что поиск часто не находит нужную страницу: тогда ответ «не уверен». Проверка ещё не испытана на новом отдельном наборе.",
    notUsed: "Пробовали, но на сайте не используется: модель узбекского стиля (около 67% точности) и поиск по узбекской Википедии (заметной пользы не дал).",
  },
  en: {
    eyebrow: "Uzbek checking", title: "Uzbek has no statistical model: sources only",
    intro: "Uzbek text (Latin or Cyrillic) does not pass through a statistical model. It is checked directly against sources: Tavily first finds pages on the internet, then Gemini compares them with the claims in the text.",
    stepsTitle: "Steps",
    steps: [
      "The search ranks Uzbek sites higher (list below) but still searches the whole internet. The list is not “trusted sources”, only a ranking preference.",
      "For every main claim, Gemini must give an exact quotation from a found page. The program itself checks that the quotation is on the page.",
      "Before a “contradicted by sources” result, a separate scoring model checks that the sources are about this very claim.",
      "When there is no evidence the result is “unsure”: not finding a source is not proof of falsehood.",
    ],
    domains: "Sites the search ranks higher", alphabets: "Latin and Cyrillic scripts are supported. The Arabic script is not.",
    resultTitle: "Current quality (21 December 2026)", result: "26 of 49 claims got the right answer (53%). The main cause is not wrong answers but the search often failing to find the right page, which gives “unsure”. The check has not yet been tried on a fresh, separate set.",
    notUsed: "Tried but not used on the site: an Uzbek wording model (about 67% accuracy) and Uzbek Wikipedia search (no clear gain).",
  },
} as const;

export function ModelUzbek() {
  const { locale } = useLanguage();
  const copy = translations[locale];

  return (
    <section id="uzbek-check" aria-labelledby="uzbek-check-heading" className="mb-5 scroll-mt-8 model-sheet p-5 sm:p-8" data-testid="uz-model-info">
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-12">
        <div className="min-w-0">
          <p className="text-sm font-bold text-brand">{copy.eyebrow}</p>
          <h2 id="uzbek-check-heading" className="mt-3 max-w-[520px] text-2xl leading-tight font-bold tracking-tight text-ink sm:text-3xl">{copy.title}</h2>
          <p className="mt-4 text-[0.9375rem] leading-[1.65] text-muted">{copy.intro}</p>
          <div className="mt-5 flex gap-3 rounded-xl bg-brand-soft p-4">
            <Search className="mt-0.5 shrink-0 text-brand" size={21} aria-hidden="true" />
            <p className="text-sm leading-[1.65] text-ink">{copy.alphabets}</p>
          </div>
        </div>
        <div className="min-w-0">
          <h3 className="text-[0.9375rem] font-bold text-ink">{copy.stepsTitle}</h3>
          <ol className="mt-2 grid list-decimal gap-2 pl-5 text-sm leading-[1.65] text-muted">
            {copy.steps.map(step => <li key={step}>{step}</li>)}
          </ol>
          <p className="mt-5 text-sm font-bold text-ink">{copy.domains}</p>
          <p className="mt-1 text-sm leading-[1.65] text-muted" translate="no">{UZBEK_PREFERRED_DOMAINS.join(" · ")}</p>
          <div className="mt-5 rounded-2xl bg-sunken p-4" data-testid="uz-model-quality">
            <p className="text-xs font-semibold text-muted">{copy.resultTitle}</p>
            <p className="mt-1 text-sm leading-[1.65] text-ink">{copy.result}</p>
          </div>
          <p className="mt-4 text-sm leading-[1.65] text-mixed">{copy.notUsed}</p>
        </div>
      </div>
    </section>
  );
}
