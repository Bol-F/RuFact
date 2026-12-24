import { RATE_TABLE_MODEL, type GeminiUnavailableReason } from "../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";

interface VerdictCopy {
  /** Short basis chips shown next to the result. */
  basisSources: string; basisStyle: string; basisNone: string; calculation: string;
  /** Source-based headlines, derived from the validated claims. */
  claimContradicted: string; oneClaimContradicted: string; claimsContradicted: string;
  claimSupported: string; claimsSupported: string;
  insufficient: string; partial: string; someSupported: string; sourcesDiffer: string;
  opinionsOnly: string; noClaims: string;
  sourcesNote: string; insufficientNote: string; partialNote: string; partialScopeNote: string;
  someSupportedNote: string; sourcesDifferNote: string; opinionsOnlyNote: string; noClaimsNote: string;
  methodNote: string;
  /** The bank's table answered by itself: no model and no search took part. */
  tableNote: string;
  /** No source conclusion. */
  checkFailed: string; checkFailedNote: string;
  noConclusion: string; noConclusionNote: string;
  notChecked: string; styleOnlyNote: string; demoNote: string; retryLater: string;
  historyReview: string;
  /** Writing-style signal from the statistical model. */
  styleSummary: string; styleFake: string; styleReal: string; styleLimit: string;
  styleNoSignals: string; styleSignals: string;
  /** Exact arithmetic. */
  calculationCorrect: string; calculationIncorrect: string; calculationNote: string;
  calculationDisclaimer: string; originalEquation: string; correctEquation: string;
}

export const verdictCopy: Record<AppLocale, VerdictCopy> = {
  en: {
    basisSources: "Source check", basisStyle: "Writing style only", basisNone: "No conclusion",
    calculation: "Calculation",
    claimContradicted: "The claim is contradicted by sources",
    oneClaimContradicted: "One of the claims is contradicted by sources",
    claimsContradicted: "Several claims are contradicted by sources",
    claimSupported: "Sources support the claim",
    claimsSupported: "Sources support the claims",
    insufficient: "Not enough evidence for a conclusion",
    partial: "Only part of the text was checked",
    someSupported: "Only some claims are supported",
    sourcesDiffer: "Sources differ",
    opinionsOnly: "The text contains only opinions",
    noClaims: "No claims to check",
    sourcesNote: "Below is what the sources say about each claim. Open the links to check the context.",
    insufficientNote: "The sources found neither confirm nor refute the claims. Check the original sources.",
    partialNote: "No overall conclusion is given. See the result for each claim below.",
    partialScopeNote: "Only part of the text was checked; the remaining claims were not compared with sources.",
    someSupportedNote: "For the rest, sources differ or there is not enough evidence. See the result for each claim.",
    sourcesDifferNote: "Some sources support the claims and others do not. See the result for each claim.",
    opinionsOnlyNote: "Opinions and value judgements cannot be confirmed or refuted by sources, so there is no conclusion.",
    noClaimsNote: "The text has no factual claims that can be compared with sources.",
    methodNote: "An AI model identified the claims and compared them with sources found by web search. The quotes were checked by software against excerpts of the pages found.",
    tableNote: "The number was compared with the Central Bank's table by software. No AI model or web search took part.",
    checkFailed: "Source check did not finish",
    checkFailedNote: "This is not a conclusion about whether the claim is true. Try again later.",
    noConclusion: "No source-based conclusion",
    noConclusionNote: "This text was not checked against sources.",
    notChecked: "Not checked against sources",
    styleOnlyNote: "Only a statistical model's assessment of the writing style is available. It does not check facts.",
    demoNote: "Demo mode: the wording was scored by simple rules; facts were not checked.",
    retryLater: "Try again later.",
    historyReview: "This history entry does not retain source evidence. Check the restored text again for an up-to-date conclusion.",
    styleSummary: "Writing-style signal — not a fact check",
    styleFake: "The wording is closer to unreliable publications in the model's training data.",
    styleReal: "The wording is closer to reliable publications in the model's training data.",
    styleLimit: "The model looks only at wording, not at facts, and is often wrong about true statements. Its score is not shown because it is not a probability that the text is true.",
    styleNoSignals: "The model did not return individual signals for this text.",
    styleSignals: "Wording the model reacted to",
    calculationCorrect: "The equation is correct", calculationIncorrect: "The equation is incorrect",
    calculationNote: "Checked by exact arithmetic.",
    calculationDisclaimer: "This equation was checked by exact arithmetic, without an AI model or web search.",
    originalEquation: "Your equation", correctEquation: "Correct equation",
  },
  ru: {
    basisSources: "По источникам", basisStyle: "Только стиль текста", basisNone: "Без вывода",
    calculation: "Вычисление",
    claimContradicted: "Утверждение противоречит источникам",
    oneClaimContradicted: "Одно из утверждений противоречит источникам",
    claimsContradicted: "Несколько утверждений противоречат источникам",
    claimSupported: "Источники подтверждают утверждение",
    claimsSupported: "Источники подтверждают утверждения",
    insufficient: "Недостаточно данных для вывода",
    partial: "Проверена только часть текста",
    someSupported: "Подтверждается только часть утверждений",
    sourcesDiffer: "Источники расходятся",
    opinionsOnly: "В тексте только мнения",
    noClaims: "Нет утверждений для проверки",
    sourcesNote: "Ниже — что сказано в источниках по каждому утверждению. Откройте ссылки, чтобы проверить контекст.",
    insufficientNote: "Найденные источники не подтверждают и не опровергают утверждения. Проверьте первоисточники.",
    partialNote: "Общий вывод не делаем — смотрите итог по каждому утверждению.",
    partialScopeNote: "Проверена только часть текста: остальные утверждения не сверялись с источниками.",
    someSupportedNote: "По остальным источники расходятся или данных недостаточно. Смотрите итог по каждому утверждению.",
    sourcesDifferNote: "Одни источники подтверждают утверждения, другие — нет. Смотрите итог по каждому утверждению.",
    opinionsOnlyNote: "Мнения и оценки нельзя подтвердить или опровергнуть источниками, поэтому вывода нет.",
    noClaimsNote: "В тексте не нашлось утверждений о фактах, которые можно сверить с источниками.",
    methodNote: "Утверждения выделила и сопоставила с найденными в интернете источниками ИИ-модель. Цитаты программно сверены с фрагментами найденных страниц.",
    tableNote: "Число сверила с таблицей Центрального банка сама программа. ИИ-модель и поиск в интернете не использовались.",
    checkFailed: "Проверка по источникам не завершилась",
    checkFailedNote: "Это не вывод об истинности утверждения. Повторите проверку позже.",
    noConclusion: "Нет вывода по источникам",
    noConclusionNote: "Этот текст не проверялся по источникам.",
    notChecked: "Проверка по источникам не выполнена",
    styleOnlyNote: "Есть только оценка стиля текста статистической моделью. Она не проверяет факты.",
    demoNote: "Демонстрационный режим: формулировки оценены простыми правилами, факты не проверялись.",
    retryLater: "Повторите проверку позже.",
    historyReview: "Источники не сохраняются в истории. Проверьте восстановленный текст заново, чтобы получить актуальный вывод.",
    styleSummary: "Сигнал стиля текста — не проверка фактов",
    styleFake: "Формулировки ближе к недостоверным публикациям из обучающих данных модели.",
    styleReal: "Формулировки ближе к достоверным публикациям из обучающих данных модели.",
    styleLimit: "Модель смотрит только на формулировки, а не на факты, и часто ошибается на верных утверждениях. Её оценка не показана: это не вероятность того, что текст правдив.",
    styleNoSignals: "Модель не вернула отдельных признаков для этого текста.",
    styleSignals: "На какие формулировки отреагировала модель",
    calculationCorrect: "Равенство верно", calculationIncorrect: "Равенство неверно",
    calculationNote: "Проверено точным вычислением.",
    calculationDisclaimer: "Равенство проверено точным вычислением, без ИИ-модели и поиска в интернете.",
    originalEquation: "Ваше равенство", correctEquation: "Верное равенство",
  },
  uz: {
    basisSources: "Manbalar bo‘yicha", basisStyle: "Faqat matn uslubi", basisNone: "Xulosasiz",
    calculation: "Hisoblash",
    claimContradicted: "Da’vo manbalarga zid",
    oneClaimContradicted: "Da’volardan biri manbalarga zid",
    claimsContradicted: "Bir nechta da’vo manbalarga zid",
    claimSupported: "Manbalar da’voni tasdiqlaydi",
    claimsSupported: "Manbalar da’volarni tasdiqlaydi",
    insufficient: "Xulosa uchun dalillar yetarli emas",
    partial: "Matnning faqat bir qismi tekshirildi",
    someSupported: "Da’volarning faqat bir qismi tasdiqlanadi",
    sourcesDiffer: "Manbalar farq qiladi",
    opinionsOnly: "Matnda faqat fikrlar bor",
    noClaims: "Tekshirish uchun da’vo topilmadi",
    sourcesNote: "Quyida har bir da’vo bo‘yicha manbalarda nima yozilgani ko‘rsatilgan. Kontekstni tekshirish uchun havolalarni oching.",
    insufficientNote: "Topilgan manbalar da’volarni na tasdiqlaydi, na rad etadi. Asl manbalarni tekshiring.",
    partialNote: "Umumiy xulosa berilmaydi — har bir da’vo bo‘yicha natijani quyida ko‘ring.",
    partialScopeNote: "Matnning faqat bir qismi tekshirildi: qolgan da’volar manbalar bilan solishtirilmadi.",
    someSupportedNote: "Qolganlari bo‘yicha manbalar farq qiladi yoki dalillar yetarli emas. Har bir da’vo bo‘yicha natijani ko‘ring.",
    sourcesDifferNote: "Ayrim manbalar da’volarni tasdiqlaydi, boshqalari tasdiqlamaydi. Har bir da’vo bo‘yicha natijani ko‘ring.",
    opinionsOnlyNote: "Fikr va baholarni manbalar bilan tasdiqlab yoki rad etib bo‘lmaydi, shuning uchun xulosa yo‘q.",
    noClaimsNote: "Matnda manbalar bilan solishtirsa bo‘ladigan faktga oid da’volar topilmadi.",
    methodNote: "Da’volarni sun’iy intellekt modeli ajratib, internetda topilgan manbalar bilan solishtirdi. Iqtiboslar topilgan sahifalar parchalari bilan dastur orqali solishtirildi.",
    tableNote: "Raqam Markaziy bank jadvali bilan dastur orqali solishtirildi. Sun’iy intellekt modeli va internet qidiruvi ishlatilmadi.",
    checkFailed: "Manbalar bo‘yicha tekshiruv yakunlanmadi",
    checkFailedNote: "Bu da’voning rostligi haqida xulosa emas. Keyinroq qayta urinib ko‘ring.",
    noConclusion: "Manbalar bo‘yicha xulosa yo‘q",
    noConclusionNote: "Bu matn manbalar bo‘yicha tekshirilmadi.",
    notChecked: "Manbalar bo‘yicha tekshirilmadi",
    styleOnlyNote: "Faqat statistik modelning matn uslubiga bergan bahosi mavjud. U faktlarni tekshirmaydi.",
    demoNote: "Namoyish rejimi: ifodalar oddiy qoidalar bilan baholandi, faktlar tekshirilmadi.",
    retryLater: "Keyinroq qayta urinib ko‘ring.",
    historyReview: "Tarix yozuvi manba dalillarini saqlamaydi. Dolzarb xulosa uchun tiklangan matnni qayta tekshiring.",
    styleSummary: "Matn uslubi signali — faktlarni tekshirish emas",
    styleFake: "Ifodalar model o‘qitilgan ma’lumotlardagi ishonchsiz nashrlarga yaqinroq.",
    styleReal: "Ifodalar model o‘qitilgan ma’lumotlardagi ishonchli nashrlarga yaqinroq.",
    styleLimit: "Model faqat ifodalarga qaraydi, faktlarga emas, va to‘g‘ri da’volarda ko‘pincha xato qiladi. Uning bahosi ko‘rsatilmaydi, chunki u matnning rost bo‘lish ehtimoli emas.",
    styleNoSignals: "Model bu matn uchun alohida belgilarni qaytarmadi.",
    styleSignals: "Model qaysi ifodalarga e’tibor berdi",
    calculationCorrect: "Tenglik to‘g‘ri", calculationIncorrect: "Tenglik noto‘g‘ri",
    calculationNote: "Aniq hisoblash orqali tekshirildi.",
    calculationDisclaimer: "Bu tenglik sun’iy intellekt modeli yoki internet qidiruvisiz aniq hisoblash orqali tekshirildi.",
    originalEquation: "Sizning tengligingiz", correctEquation: "To‘g‘ri tenglik",
  },
};

/** Why a source check produced no conclusion, in plain language for every locale. */
export const unavailableReasonCopy: Record<AppLocale, Record<GeminiUnavailableReason, string>> = {
  en: {
    "not-configured": "Source checking is not configured on this server.",
    "search-not-configured": "Web search is not configured on this server.",
    "search-rate-limited": "The limit for source checks has been reached for now.",
    "no-search-results": "Search found no suitable sources for this text.",
    "search-error": "Web search is temporarily unavailable.",
    "primary-unavailable": "Source checking was not run for this text.",
    timeout: "Source checking took too long and was stopped.",
    "rate-limited": "The request limit for the AI model has been reached for now.",
    blocked: "The AI model did not process this text because of safety restrictions.",
    "invalid-response": "The AI model's answer failed the format and quotation checks, so no conclusion is shown.",
    "upstream-error": "The AI model is temporarily unavailable.",
  },
  ru: {
    "not-configured": "Проверка по источникам не настроена на этом сервере.",
    "search-not-configured": "Поиск в интернете не настроен на этом сервере.",
    "search-rate-limited": "Лимит проверок по источникам временно исчерпан.",
    "no-search-results": "Поиск не нашёл подходящих источников для этого текста.",
    "search-error": "Поиск в интернете временно недоступен.",
    "primary-unavailable": "Проверка по источникам для этого текста не запускалась.",
    timeout: "Проверка по источникам заняла слишком много времени и была остановлена.",
    "rate-limited": "Лимит запросов к ИИ-модели временно исчерпан.",
    blocked: "ИИ-модель не обработала этот текст из-за ограничений безопасности.",
    "invalid-response": "Ответ ИИ-модели не прошёл проверку формата и цитат, поэтому вывод не показан.",
    "upstream-error": "ИИ-модель временно недоступна.",
  },
  uz: {
    "not-configured": "Manbalar bo‘yicha tekshiruv bu serverda sozlanmagan.",
    "search-not-configured": "Internet qidiruvi bu serverda sozlanmagan.",
    "search-rate-limited": "Manbalar bo‘yicha tekshiruvlar limiti vaqtincha tugadi.",
    "no-search-results": "Qidiruv bu matn uchun mos manbalar topmadi.",
    "search-error": "Internet qidiruvi vaqtincha ishlamayapti.",
    "primary-unavailable": "Bu matn uchun manbalar bo‘yicha tekshiruv ishga tushirilmadi.",
    timeout: "Manbalar bo‘yicha tekshiruv juda uzoq davom etdi va to‘xtatildi.",
    "rate-limited": "Sun’iy intellekt modeliga so‘rovlar limiti vaqtincha tugadi.",
    blocked: "Sun’iy intellekt modeli xavfsizlik cheklovlari sababli bu matnni qayta ishlamadi.",
    "invalid-response": "Sun’iy intellekt modeli javobi format va iqtiboslar tekshiruvidan o‘tmadi, shuning uchun xulosa ko‘rsatilmadi.",
    "upstream-error": "Sun’iy intellekt modeli vaqtincha ishlamayapti.",
  },
};

/** How the answer was reached, in words that are true for who gave it. */
export const methodNoteOf = (model: string, locale: AppLocale) =>
  model === RATE_TABLE_MODEL ? verdictCopy[locale].tableNote : verdictCopy[locale].methodNote;
