"use client";

import { ShieldCheck } from "lucide-react";
import { GirihSeal } from "#src/shared/ui/GirihStar.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const translations = {
  uz: {
    eyebrow: "Joriy tekshiruv yo‘llari", title: "Har matn bir xil tekshirilmaydi",
    lead: "Tekshiruv faqat «Matnni tekshirish» bosilganda boshlanadi. Yo‘l interfeys tiliga emas, yuborilgan matnga qarab tanlanadi.",
    routes: [
      { title: "Aniq arifmetika", badge: "Avval tenglik tekshiriladi", description: "2 + 2 = 5 kabi to‘liq tengliklar mahalliy aniq hisob-kitob bilan tekshiriladi. Qo‘shish, ayirish, ko‘paytirish, bo‘lish, qavs va o‘nli sonlar qo‘llanadi.", detail: "AI va internet qidiruvisiz · ehtimollik foizisiz" },
      { title: "Tavily → Gemini", badge: "O‘zbek · rus · ingliz", description: "Sozlangan internet tekshiruvi Tavily’dan 6 tagacha HTTPS manba topadi. Gemini topilgan parchalarni matndagi 6 tagacha asosiy da’vo bilan solishtiradi va aniq iqtibos keltirishi shart; iqtibos sahifada borligini dastur o‘zi tekshiradi. Asosiy Gemini modeli kunlik limitga yetsa, xuddi shu ishni ikkinchi Gemini modeli bajaradi. O‘zbekcha (lotin/kirill) matn statistik modeldan o‘tmaydi.", detail: "Bitta Basic qidiruv, xulosa chiqmasa yana bittasi · butun internet yoki barcha faktlar qamrovi emas" },
      { title: "Qo‘shimcha ML signali", badge: "Faqat rus va ingliz", description: "Har bir tilning alohida TF-IDF + logistik regressiya modeli matnning so‘z va belgi naqshlarini baholaydi. Bu faktning rostligini isbotlamaydi. Model faqat manbalar tekshiruvi so‘ralmaganda ishlaydi; uning bahosi bunday tekshiruv yonida ham, o‘rnida ham ko‘rsatilmaydi.", detail: "Manbalar xulosasida qatnashmaydi · faqat uslub belgisi" },
    ],
    verdictTitle: "Manbalarga asoslangan xulosa qanday tanlanadi?",
    verdicts: [
      { label: "REAL", title: "Manbalar da’volarni tasdiqlaydi", text: "Ajratilgan faktik da’volarning barchasi topilgan manbalar bilan tasdiqlangan va qamrov to‘liq deb belgilangan." },
      { label: "FAKE", title: "Manbalarga zid", text: "Kamida bitta faktik da’vo topilgan manbalarga zid. Bu butun matndagi har bir jumla yolg‘on degani emas. «Zid» deb ko‘rsatishdan oldin alohida baholash modeli manbalar aynan shu da’vo haqida ekanini tekshiradi; manbalar o‘xshash, lekin boshqa voqea haqida bo‘lsa, da’vo tasdiqlanmagan holda qoladi." },
      { label: "UNSURE", title: "Umumiy xulosa yo‘q", text: "Rad etilgan faktik da’vo yo‘q, lekin dalil yetarli emas, natija aralash, qamrov qisman yoki matn faqat fikrdan iborat. Manba topilmasligi yolg‘onlik isboti emas." },
    ],
    correctionTitle: "Faqat hukm emas: sabab va tuzatish",
    correction: "RuFact asl da’voni o‘zgartirmasdan keltiradi, ziddiyat sababini va dalil parchasini ko‘rsatadi. Manbalar to‘g‘ri faktni tasdiqlasa, alohida qisqa tuzatish ham beriladi. Dalil bo‘lmasa, tuzatish o‘ylab topilmaydi.",
    example: "Masalan: «Samarqand O‘zbekiston poytaxti» → manba Toshkent poytaxt ekanini tasdiqlasa, xatoning sababi va «O‘zbekiston poytaxti — Toshkent» tuzatishi ko‘rsatiladi.",
    warning: "Havola va aniq iqtibos dalilning qayerdan kelganini ko‘rsatadi, lekin AI talqini to‘g‘riligini kafolatlamaydi. Muhim qarorlar oldidan asl manba, sana va kontekstni tekshiring.",
  },
  ru: {
    eyebrow: "Текущие пути проверки", title: "Разным текстам — разная проверка",
    lead: "Проверка начинается только после «Проверить текст». Путь выбирается по содержимому текста, а не по языку интерфейса.",
    routes: [
      { title: "Точная арифметика", badge: "Сначала проверяем равенство", description: "Полные равенства вроде 2 + 2 = 5 проверяются точным локальным расчётом. Поддерживаются сложение, вычитание, умножение, деление, скобки и десятичные числа.", detail: "Без AI и интернет-поиска · без процента вероятности" },
      { title: "Tavily → Gemini", badge: "Узбекский · русский · английский", description: "Tavily находит до 6 HTTPS-источников. Gemini сопоставляет найденные фрагменты с максимум 6 основными утверждениями и обязан привести точную цитату; есть ли цитата на странице, проверяет сама программа. Если основная модель Gemini исчерпала дневной лимит, то же делает вторая модель Gemini. Узбекский текст (латиница/кириллица) не проходит через статистическую модель.", detail: "Один Basic-поиск, без вывода — ещё один · не весь интернет и не все факты" },
      { title: "Дополнительный ML-сигнал", badge: "Только русский и английский", description: "Отдельная для каждого языка модель TF-IDF + логистическая регрессия оценивает сочетания слов и символов. Это не доказательство истинности факта. Модель работает, только когда проверка по источникам не запрошена; рядом с ней или вместо неё её оценка не показывается.", detail: "Не участвует в выводе по источникам · только сигнал стиля" },
    ],
    verdictTitle: "Как выбирается вывод по источникам?",
    verdicts: [
      { label: "REAL", title: "Источники подтверждают утверждения", text: "Все выделенные фактические утверждения поддержаны найденными источниками, а охват отмечен как полный." },
      { label: "FAKE", title: "Противоречит источникам", text: "Хотя бы одно фактическое утверждение противоречит найденным источникам. Это не означает, что каждое предложение в тексте ложно. Перед показом «противоречит» отдельная оценочная модель проверяет, что источники говорят именно об этом утверждении; если они о похожем, но другом событии, утверждение остаётся неподтверждённым." },
      { label: "UNSURE", title: "Без общего вывода", text: "Нет опровергнутых фактических утверждений, но данных недостаточно, вывод неоднозначен, охват частичный или текст содержит только мнение. Отсутствие источника не доказывает ложность." },
    ],
    correctionTitle: "Не только вердикт: причина и исправление",
    correction: "RuFact цитирует исходное утверждение без подмены смысла, объясняет противоречие и показывает фрагмент доказательства. Если источник подтверждает верный факт, отдельно появляется короткое исправление. Без доказательства замена не придумывается.",
    example: "Например: «Самарканд — столица Узбекистана» → если источник подтверждает, что столица — Ташкент, результат объяснит ошибку и предложит: «Столица Узбекистана — Ташкент».",
    warning: "Ссылка и точная цитата показывают происхождение доказательства, но не гарантируют правильность AI-интерпретации. Перед важным решением откройте первоисточник и проверьте дату и контекст.",
  },
  en: {
    eyebrow: "Current verification paths", title: "Different text, different checks",
    lead: "Checking starts only when you press “Check text”. The route follows the submitted text, not the interface language.",
    routes: [
      { title: "Exact arithmetic", badge: "Equations are checked first", description: "Complete equations such as 2 + 2 = 5 use exact local calculation. Addition, subtraction, multiplication, division, parentheses and decimal numbers are supported.", detail: "No AI or internet search · no probability percentage" },
      { title: "Tavily → Gemini", badge: "Uzbek · Russian · English", description: "Tavily finds up to 6 HTTPS sources. Gemini compares their passages with up to 6 main claims and must give an exact quotation; the program itself checks that the quotation is on the page. If the main Gemini model has used up its daily limit, a second Gemini model does the same job. Uzbek text (Latin/Cyrillic) bypasses statistical models.", detail: "One Basic search, one more if nothing is settled · not the whole internet or every fact" },
      { title: "Additional ML signal", badge: "Russian and English only", description: "A separate TF-IDF + logistic regression model for each language scores word and character patterns. This does not establish factual truth. It runs only when no source check was asked for; its rating is never shown beside a source check or in place of one.", detail: "No part in source-based conclusions · a writing-style note only" },
    ],
    verdictTitle: "How are source-based verdicts chosen?",
    verdicts: [
      { label: "REAL", title: "Sources support the claims", text: "All extracted factual claims are supported by retrieved sources and coverage is marked complete." },
      { label: "FAKE", title: "Contradicted by sources", text: "At least one factual claim contradicts retrieved sources. This does not mean that every sentence in the text is false. Before “contradicted” is shown, a separate scoring model checks that the sources are about this very claim; if they describe a similar but different event, the claim stays unconfirmed." },
      { label: "UNSURE", title: "No overall conclusion", text: "No factual claim is contradicted, but evidence is insufficient or mixed, coverage is partial, or the text contains only opinion. Not finding a source is not proof of falsehood." },
    ],
    correctionTitle: "Beyond a verdict: reasons and corrections",
    correction: "RuFact quotes the original claim without rewriting its meaning, explains contradictions and shows an evidence passage. When sources establish a replacement fact, a short correction appears separately. Without evidence, it does not invent a replacement.",
    example: "For example: “Samarkand is the capital of Uzbekistan” → if a source establishes Tashkent as the capital, the result explains the error and suggests: “Tashkent is the capital of Uzbekistan”.",
    warning: "A link and an exact quotation establish where evidence came from, not that the AI interpreted it correctly. Open the primary source and check its date and context before important decisions.",
  },
} as const;

const routeIds = ["arithmetic", "sources", "statistical"] as const;

const verdictTones = {
  REAL: { seal: "SUPPORTED", text: "text-supported" },
  FAKE: { seal: "CONTRADICTED", text: "text-contradicted" },
  UNSURE: { seal: "MIXED", text: "text-mixed" },
} as const;

export function ModelSystemOverview() {
  const { locale } = useLanguage();
  const copy = translations[locale];

  return (
    <section aria-labelledby="system-overview-heading" id="verification" className="regional-model-architecture scroll-mt-6 pt-5" data-testid="model-system-overview">
      <div className="pb-5">
        <p className="text-sm font-semibold text-brand">{copy.eyebrow}</p>
        <h2 id="system-overview-heading" className="mt-1 text-2xl leading-tight font-bold tracking-tight text-ink sm:text-3xl">{copy.title}</h2>
        <p className="mt-3 max-w-[780px] text-[0.9375rem] leading-[1.65] text-muted">{copy.lead}</p>
      </div>
      <div className="regional-model-stages model-sheet grid divide-y divide-line lg:grid-cols-3 lg:divide-x lg:divide-y-0" data-testid="model-routing">
        {copy.routes.map((route, index) => (
          <article key={routeIds[index]} data-testid={`model-route-${routeIds[index]}`} className="regional-model-stage flex min-w-0 flex-col p-5 sm:p-7">
            <h3 className="text-xl font-bold tracking-[-0.02em] text-ink">{route.title}</h3>
            <p className="mt-1 text-sm font-semibold leading-relaxed text-brand">{route.badge}</p>
            <p className="my-4 text-[0.9375rem] leading-[1.65] text-muted">{route.description}</p>
            <p className="regional-model-stage-detail mt-auto border-t border-line pt-4 text-xs font-semibold leading-[1.55] text-muted">{route.detail}</p>
          </article>
        ))}
      </div>
      <div className="model-sheet mt-5 p-5 sm:p-8" data-testid="model-verdict-rules">
        <h3 className="text-xl font-bold tracking-tight sm:text-2xl text-ink">{copy.verdictTitle}</h3>
        <ul className="mt-5 divide-y divide-line border-y border-line">
          {copy.verdicts.map(verdict => (
            <li key={verdict.label} className="grid min-w-0 grid-cols-[36px_minmax(0,1fr)] items-start gap-x-4 gap-y-1 py-4 md:grid-cols-[36px_minmax(0,1fr)_minmax(0,2fr)]">
              <GirihSeal tone={verdictTones[verdict.label].seal} />
              <h4 className={`mt-2 text-[0.9375rem] font-extrabold ${verdictTones[verdict.label].text}`}>{verdict.title}</h4>
              <p className="col-start-2 text-sm leading-[1.65] text-muted md:col-start-3 md:mt-2">{verdict.text}</p>
            </li>
          ))}
        </ul>
        <div className="mt-7" data-testid="model-claim-corrections">
          <h3 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{copy.correctionTitle}</h3>
          <p className="mt-2 max-w-[1000px] text-[0.9375rem] leading-[1.65] text-muted">{copy.correction}</p>
          <p className="mt-4 rounded-xl bg-brand-soft p-4 text-base leading-relaxed text-ink">{copy.example}</p>
        </div>
      </div>
      <div className="flex gap-3 px-3 py-6">
        <ShieldCheck className="mt-0.5 shrink-0 text-supported" size={19} aria-hidden="true" />
        <p className="text-sm leading-[1.65] text-muted">{copy.warning}</p>
      </div>
    </section>
  );
}
