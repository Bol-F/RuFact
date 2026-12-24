"use client";

import { ShieldCheck } from "lucide-react";
import { GirihSeal } from "#src/shared/ui/GirihStar.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const translations = {
  uz: {
    eyebrow: "Joriy tekshiruv yo‘llari", title: "Har matn bir xil tekshirilmaydi",
    lead: "Tekshiruvni faqat o‘zingiz boshlaysiz: «Matnni tekshirish» tugmasi yoki Enter bilan. Birinchi tekshiruvdan oldin maxfiylik siyosatiga rozilik so‘raladi. Yo‘l interfeys tiliga emas, yuborilgan matnga qarab tanlanadi.",
    routes: [
      { title: "Aniq arifmetika", badge: "Birinchi navbatda, AI’siz", description: "Matn faqat 2 + 2 = 5 kabi tenglikdan iborat bo‘lsa, uni dasturning o‘zi aniq hisoblaydi. Qo‘shish, ayirish, ko‘paytirish, bo‘lish, qavs va nuqta bilan yozilgan o‘nli sonlar (2.5) qo‘llanadi. Matnda faqat Markaziy bankning dollar, yevro yoki rubl bo‘yicha rasmiy kursi aytilgan bo‘lsa, dastur uni avval bankning o‘z jadvali bilan solishtiradi. Jadval bilan hal bo‘lmasa, odatdagi tekshiruv ishlaydi.", detail: "AI va internet qidiruvisiz · ehtimollik foizisiz" },
      { title: "Tavily → Gemini", badge: "O‘zbek · rus · ingliz", description: "Tavily internetdan 6 tagacha HTTPS manba topadi. Gemini topilgan parchalarni matndagi 6 tagacha asosiy da’vo bilan solishtiradi. «Tasdiqlaydi» yoki «zid» deyish uchun u aniq iqtibos keltirishi shart; bu iqtibos topilgan manba matnida borligini dastur o‘zi tekshiradi. Asosiy Gemini modeli limitga yetsa yoki xato qaytarsa, shu ishni ikkinchi Gemini modeli bajarishi mumkin. Rasmiy valyuta kursi va O‘zbekiston aholisi soni haqidagi da’volarga rasmiy jadval ham manba sifatida qo‘shiladi.", detail: "Bitta Basic qidiruv, xulosa chiqmasa boshqa tilda yana bittasi bo‘lishi mumkin · butun internet yoki barcha faktlar qamrovi emas" },
      { title: "Matn uslubi modellari", badge: "Saytdagi tekshiruvda ishlatilmaydi", description: "Rus va ingliz tillari uchun alohida TF-IDF + logistik regressiya modellari bor. Ular so‘z va belgi naqshlariga qarab matn uslubini baholaydi, faktning rostligini emas. Sayt va Telegram botdagi tekshiruvlarda ular ishlamaydi. Ularning bahosini faqat manbalar tekshiruvi so‘ralmagan API so‘rovi olishi mumkin.", detail: "Manbalar xulosasida qatnashmaydi · uslub, rostlik emas" },
    ],
    verdictTitle: "Manbalarga asoslangan xulosa qanday tanlanadi?",
    verdicts: [
      { label: "REAL", title: "Manbalar da’volarni tasdiqlaydi", text: "Ajratilgan faktik da’volarning barchasi topilgan manbalar bilan tasdiqlangan va qamrov to‘liq deb belgilangan. Har bir tasdiqni dastur yana bir bor tekshiradi: da’vodagi yil yoki raqam keltirilgan manbada bormi, iqtibosda boshqa sana yoki teskari ma’no yo‘qmi? Nomuvofiqlik topsa, da’vo «Dalillar yetarli emas» deb ko‘rsatiladi. Lekin hamma xatoni ham topa olmaydi." },
      { label: "FAKE", title: "Manbalarga zid", text: "Kamida bitta faktik da’vo topilgan manbalarga zid. Bu butun matndagi har bir jumla yolg‘on degani emas. Gemini «zid» desa, odatda yana bir AI modelidan ham so‘raladi: manbalar aynan shu da’voga zidmi? U bunga yetarli asos topmasa (masalan, manbalar o‘xshash, lekin boshqa voqea haqida bo‘lsa), da’vo «Dalillar yetarli emas» deb ko‘rsatiladi. Lekin bunday xatolarning hammasi ham shu yo‘l bilan aniqlanavermaydi." },
      { label: "UNSURE", title: "Umumiy xulosa yo‘q", text: "Hech bir da’vo «zid» deb belgilanmagan, lekin dalil barcha da’volar uchun yetarli emas, manbalar farq qiladi, matnning faqat bir qismi tekshirilgan yoki unda faqat fikr va bashoratlar bor. Gap haqiqatan aytilgan, lekin mazmuni manbalarga zid bo‘lsa, izohda ikkalasi ham aytiladi. Manba topilmasligi yolg‘onlik isboti emas." },
    ],
    correctionTitle: "Faqat hukm emas: sabab va tuzatish",
    correction: "RuFact asl da’voni o‘zgartirmasdan keltiradi, ziddiyat sababini va dalil parchasini ko‘rsatadi. To‘g‘ri faktni manba parchasi bilan asoslash mumkin bo‘lsa, alohida qisqa tuzatish ham berilishi mumkin. Bunday parcha bo‘lmasa, tuzatish ko‘rsatilmaydi.",
    example: "Masalan: «Samarqand O‘zbekiston poytaxti» → manba Toshkent poytaxt ekanini tasdiqlasa, xatoning sababi va «O‘zbekiston poytaxti — Toshkent» tuzatishi ko‘rsatiladi.",
    warning: "Havola va aniq iqtibos dalilning qayerdan kelganini ko‘rsatadi, lekin AI talqini to‘g‘riligini kafolatlamaydi. Muhim qarorlar oldidan asl manba, sana va kontekstni tekshiring.",
  },
  ru: {
    eyebrow: "Текущие пути проверки", title: "Разным текстам — разная проверка",
    lead: "Проверку запускаете только вы: кнопкой «Проверить текст» или клавишей Enter. Перед первой проверкой нужно согласиться с политикой конфиденциальности. Путь выбирается по содержимому текста, а не по языку интерфейса.",
    routes: [
      { title: "Точная арифметика", badge: "В первую очередь, без AI", description: "Если текст состоит только из равенства вроде 2 + 2 = 5, его точно вычисляет сама программа. Поддерживаются сложение, вычитание, умножение, деление, скобки и десятичные числа с точкой (2.5). Если в тексте назван только официальный курс Центрального банка для доллара, евро или рубля, программа сначала сверяет его с таблицей самого банка. Когда таблица не решает вопрос, идёт обычная проверка.", detail: "Без AI и интернет-поиска · без процента вероятности" },
      { title: "Tavily → Gemini", badge: "Узбекский · русский · английский", description: "Tavily находит до 6 HTTPS-источников. Gemini сопоставляет найденные фрагменты с максимум 6 основными утверждениями. Чтобы сказать «подтверждают» или «противоречит», он обязан привести точную цитату; есть ли она в тексте найденного источника, проверяет сама программа. Если основная модель Gemini исчерпала лимит или отвечает ошибкой, ту же работу может сделать вторая модель Gemini. К утверждениям об официальном курсе валют и о численности населения Узбекистана как источник добавляется и официальная таблица.", detail: "Один Basic-поиск; если вывода нет, возможен ещё один на другом языке · не весь интернет и не все факты" },
      { title: "Модели стиля текста", badge: "В проверках на сайте не используются", description: "Для русского и английского есть отдельные модели TF-IDF + логистическая регрессия. По сочетаниям слов и символов они оценивают стиль текста, а не истинность факта. В проверках на сайте и в Telegram-боте они не работают. Их оценку можно получить только через API, если не включать проверку по источникам.", detail: "Не участвуют в выводе по источникам · стиль, а не истинность" },
    ],
    verdictTitle: "Как выбирается вывод по источникам?",
    verdicts: [
      { label: "REAL", title: "Источники подтверждают утверждения", text: "Все выделенные фактические утверждения поддержаны найденными источниками, а охват отмечен как полный. Каждое подтверждение программа проверяет ещё раз: есть ли год и число из утверждения в процитированном источнике, нет ли в цитате другой даты или обратного смысла? Если программа находит расхождение, утверждение получает отметку «Недостаточно данных». Но находит она не все ошибки." },
      { label: "FAKE", title: "Противоречит источникам", text: "Хотя бы одно фактическое утверждение противоречит найденным источникам. Это не означает, что каждое предложение в тексте ложно. Если Gemini говорит «противоречит», обычно спрашивают ещё одну AI-модель: действительно ли источники противоречат именно этому утверждению? Если оснований для этого мало (например, источники описывают похожее, но другое событие), утверждение получает отметку «Недостаточно данных». Но так удаётся поймать не все подобные ошибки." },
      { label: "UNSURE", title: "Без общего вывода", text: "Ни одно утверждение не отмечено как противоречащее источникам, но данных хватает не для всех утверждений, источники расходятся, проверена только часть текста или в нём только мнения и прогнозы. Если слова действительно были сказаны, но источники противоречат их содержанию, пояснение говорит и о том, и о другом. Отсутствие источника не доказывает ложность." },
    ],
    correctionTitle: "Не только вердикт: причина и исправление",
    correction: "RuFact цитирует исходное утверждение без подмены смысла, объясняет противоречие и показывает фрагмент доказательства. Если верный факт можно подкрепить фрагментом источника, отдельно может появиться короткое исправление. Без такого фрагмента исправление не показывается.",
    example: "Например: «Самарканд — столица Узбекистана» → если источник подтверждает, что столица — Ташкент, результат объяснит ошибку и предложит: «Столица Узбекистана — Ташкент».",
    warning: "Ссылка и точная цитата показывают происхождение доказательства, но не гарантируют правильность AI-интерпретации. Перед важным решением откройте первоисточник и проверьте дату и контекст.",
  },
  en: {
    eyebrow: "Current verification paths", title: "Different text, different checks",
    lead: "Only you start a check: press “Check text” or Enter. Before the first check you have to agree to the privacy policy. The route follows the submitted text, not the interface language.",
    routes: [
      { title: "Exact arithmetic", badge: "Tried first, without AI", description: "When a text is only an equation such as 2 + 2 = 5, the program itself checks it by exact arithmetic. Addition, subtraction, multiplication, division, parentheses and decimals written with a point (2.5) are supported. A text that states only the Central Bank’s official rate of the dollar, euro or rouble is first compared with the bank’s own table. When the table does not settle it, the usual check runs.", detail: "No AI or internet search · no probability percentage" },
      { title: "Tavily → Gemini", badge: "Uzbek · Russian · English", description: "Tavily finds up to 6 HTTPS sources. Gemini compares their passages with up to 6 main claims. To say “supported” or “contradicted” it must give an exact quotation; the program itself checks that the quotation is in the text of the source that was found. If the main Gemini model has reached its limit or answers with an error, a second Gemini model can do the same job. For claims about official exchange rates and the population of Uzbekistan, the official table is added as a source.", detail: "One Basic search, possibly one more in another language if there is no conclusion · not the whole internet or every fact" },
      { title: "Writing-style models", badge: "Not used in checks on the site", description: "There are separate TF-IDF + logistic regression models for Russian and English. They use word and character patterns to rate how a text is written, not whether a fact is true. They do not run in checks on the site or in the Telegram bot. Only an API request that does not ask for the source check can get their rating.", detail: "No part in source-based conclusions · style, not truth" },
    ],
    verdictTitle: "How are source-based verdicts chosen?",
    verdicts: [
      { label: "REAL", title: "Sources support the claims", text: "All extracted factual claims are supported by retrieved sources and coverage is marked complete. The program checks every confirmation once more: are the year and the number from the claim in the quoted source, and does the quotation give another date or say the opposite? If it finds a mismatch, the claim is shown as “Not enough evidence”. It does not find every mistake." },
      { label: "FAKE", title: "Contradicted by sources", text: "At least one factual claim contradicts retrieved sources. This does not mean that every sentence in the text is false. When Gemini says “contradicted”, another AI model is normally asked too: do the sources really contradict this very claim? If it finds little reason to think so (for example, the sources describe a similar but different event), the claim is shown as “Not enough evidence”. This does not catch every such mistake." },
      { label: "UNSURE", title: "No overall conclusion", text: "No claim is marked as contradicted, but there is not enough evidence for every claim, the sources differ, only part of the text was checked, or it contains only opinions and forecasts. If the words were really said but the sources contradict what was said, the explanation says both. Not finding a source is not proof of falsehood." },
    ],
    correctionTitle: "Beyond a verdict: reasons and corrections",
    correction: "RuFact quotes the original claim without rewriting its meaning, explains contradictions and shows an evidence passage. When a passage from the sources backs the correct fact, a short correction can appear separately. Without such a passage, no correction is shown.",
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
