"use client";

import { Search } from "lucide-react";
import { INTERNATIONAL_PREFERRED_DOMAINS, UZBEK_PREFERRED_DOMAINS } from "#src/modules/sources/domain/preferred-domains.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const translations = {
  uz: {
    eyebrow: "O‘zbekcha tekshiruv", title: "O‘zbek tili uchun statistik model yo‘q: faqat manbalar",
    intro: "O‘zbekcha matnning (lotin yoki kirill) uslubini ham, rostligini ham hech qanday statistik model baholamaydi. U manbalar bo‘yicha tekshiriladi: Tavily internetdan sahifalar topadi, Gemini ularni matndagi da’volar bilan solishtiradi. Dalil qoidalari rus va ingliz tillaridagi bilan bir xil.",
    stepsTitle: "Qadamlar",
    steps: [
      "Qidiruv ayrim saytlarni oldinga qo‘yadi. Bu matnning tiliga emas, mavzusiga bog‘liq (ro‘yxatlar quyida). Tekshiruvdan oldin «Mavzu» tanlansa, shu soha saytlari ham qo‘shilishi mumkin. Boshqa saytlardan ham qidiriladi, lekin Telegram, Facebook, YouTube kabi ijtimoiy tarmoqlar manba bo‘la olmaydi. Bu ro‘yxatlar «ishonchli manbalar» degani emas: ulardagi saytlar natijalarda faqat oldinroq turadi.",
      "«Tasdiqlaydi» yoki «zid» deyish uchun Gemini aniq iqtibos keltirishi shart. Iqtibos topilgan manba matnida borligini dastur o‘zi tekshiradi.",
      "Gemini «zid» desa, odatda yana bir AI modelidan ham so‘raladi: manbalar aynan shu da’voga zidmi? U bunga yetarli asos topmasa, da’vo «Dalillar yetarli emas» deb ko‘rsatiladi.",
      "Birinchi qidiruvdan xulosa chiqmasa va vaqt hamda limit yetsa, xulosasiz qolgan bitta da’vo ingliz tilida yana bir marta qidiriladi. Shuning uchun manbalar orasida inglizcha sahifalar ham uchraydi.",
      "Shunda ham dalil yetarli bo‘lmasa, umumiy xulosa berilmaydi: manba topilmasligi yolg‘on degani emas.",
    ],
    domains: "Matn faqat O‘zbekiston haqida bo‘lsa, oldinga qo‘yiladigan saytlar", moreDomains: "Boshqa mavzularda bularga qo‘shiladi", alphabets: "Qo‘llab-quvvatlanadi: lotin va kirill yozuvi. Arab yozuvi qo‘llab-quvvatlanmaydi.",
    resultTitle: "Oxirgi o‘lchov (2026-yil 22-dekabr, saqlangan javoblarda)", result: "49 ta sinov da’vosining 44 tasiga to‘g‘ri javob berildi (90%), xato javob bo‘lmadi, 5 tasida xulosa chiqmadi. 21-dekabrdagi versiyada to‘g‘ri javob 26 ta edi (53%). Qoidalar aynan shu da’volarda sozlangan, shuning uchun yangi matnlarda natija pastroq bo‘lishi mumkin: ikkinchi qidiruvsiz oldingi versiya boshqa 40 ta o‘zbekcha da’vodan 14 tasiga to‘g‘ri javob bergan. Hozirgi versiya alohida yangi to‘plamda hali sinalmagan.",
    notUsed: "Sinab ko‘rilgan, lekin saytda ishlatilmaydigan narsalar: o‘zbekcha uslub modeli (taxminan 67% aniqlik) va o‘zbekcha Vikipediya qidiruvi (ensiklopediyaga oid da’volarda yordam berdi, aralash da’volarda natijani deyarli o‘zgartirmadi).",
  },
  ru: {
    eyebrow: "Проверка на узбекском", title: "Для узбекского нет статистической модели: только источники",
    intro: "Ни стиль, ни истинность узбекского текста (латиница или кириллица) статистическая модель не оценивает. Он проверяется по источникам: Tavily находит страницы в интернете, Gemini сопоставляет их с утверждениями из текста. Правила доказательств те же, что для русского и английского.",
    stepsTitle: "Шаги",
    steps: [
      "Поиск ставит некоторые сайты выше. Это зависит не от языка текста, а от его темы (списки ниже). Если перед проверкой выбрать «Тему», могут добавиться сайты этой области. Другие сайты тоже просматриваются, но Telegram, Facebook, YouTube и другие соцсети как источники не используются. Эти списки — не «надёжные источники», а только предпочтение при сортировке.",
      "Чтобы сказать «подтверждают» или «противоречит», Gemini обязан привести точную цитату. Есть ли она в тексте найденного источника, проверяет сама программа.",
      "Если Gemini говорит «противоречит», обычно спрашивают ещё одну AI-модель: действительно ли источники противоречат именно этому утверждению? Если оснований для этого мало, утверждение получает отметку «Недостаточно данных».",
      "Если первый поиск не дал вывода, а время и лимит позволяют, по одному утверждению, оставшемуся без вывода, поиск повторяется на английском. Поэтому среди источников бывают английские страницы.",
      "Если данных всё равно недостаточно, общего вывода нет: отсутствие источника не доказывает ложность.",
    ],
    domains: "Сайты, которые поиск ставит выше, если текст только об Узбекистане", moreDomains: "Для других тем к ним добавляются", alphabets: "Поддерживаются латиница и кириллица. Арабская графика не поддерживается.",
    resultTitle: "Последнее измерение (22 декабря 2026, на сохранённых ответах)", result: "Верный ответ получен на 44 из 49 тестовых утверждений (90%), ошибочных нет, по 5 вывода не было. У версии от 21 декабря было 26 верных (53%). Правила настраивались на этих же утверждениях, поэтому на новых текстах результат может быть ниже: более ранняя версия, без второго поиска, верно ответила на 14 из 40 других узбекских утверждений. Нынешняя версия ещё не испытана на новом отдельном наборе.",
    notUsed: "Пробовали, но на сайте не используется: модель узбекского стиля (около 67% точности) и поиск по узбекской Википедии (помог на энциклопедических утверждениях, на смешанных почти ничего не изменил).",
  },
  en: {
    eyebrow: "Uzbek checking", title: "Uzbek has no statistical model: sources only",
    intro: "No statistical model rates the style or the truth of an Uzbek text (Latin or Cyrillic). It is checked against sources: Tavily finds pages on the internet, then Gemini compares them with the claims in the text. The rules of evidence are the same as for Russian and English.",
    stepsTitle: "Steps",
    steps: [
      "The search ranks some sites higher. That depends on the subject of the text, not on its language (lists below). If you choose a topic before the check, sites of that field may be added. Other sites are searched too, but Telegram, Facebook, YouTube and similar networks are never used as sources. The lists are not “trusted sources”, only a ranking preference.",
      "To say “supported” or “contradicted”, Gemini must give an exact quotation. The program itself checks that the quotation is in the text of the source that was found.",
      "When Gemini says “contradicted”, another AI model is normally asked too: do the sources really contradict this very claim? If it finds little reason to think so, the claim is shown as “Not enough evidence”.",
      "If the first search leads to no conclusion, and time and the limit allow, one open claim is searched once more in English. That is why English pages can appear among the sources.",
      "If there is still not enough evidence, there is no overall conclusion: not finding a source is not proof of falsehood.",
    ],
    domains: "Sites the search ranks higher for a text only about Uzbekistan", moreDomains: "Added to them for any other subject", alphabets: "Latin and Cyrillic scripts are supported. The Arabic script is not.",
    resultTitle: "Latest measurement (22 December 2026, on saved answers)", result: "44 of 49 test claims got the right answer (90%), none got a wrong one, and 5 got no conclusion. The version of 21 December had 26 right (53%). The rules were tuned on these same claims, so the result on new texts may be lower: an earlier version, without the second search, got 14 right on a separate set of 40 Uzbek claims. The present version has not yet been tried on a fresh, separate set.",
    notUsed: "Tried but not used on the site: an Uzbek wording model (about 67% accuracy) and Uzbek Wikipedia search (it helped with encyclopedia-style claims and made almost no difference on mixed ones).",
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
          <p className="mt-3 text-sm font-bold text-ink">{copy.moreDomains}</p>
          <p className="mt-1 text-sm leading-[1.65] text-muted" translate="no">{INTERNATIONAL_PREFERRED_DOMAINS.join(" · ")}</p>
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
