import type { AppLocale } from "#src/shared/i18n/i18n.ts";

/**
 * Words for the source-check result: the marked text, the claim list and the
 * source cards. Uzbek wording is a draft until a native speaker reviews it.
 */
export interface CheckResultCopy {
  yourText: string;
  yourTextNote: string;
  claims: string;
  claimNumber: (n: number) => string;
  /** Read after a marked phrase by screen readers. */
  markSuffix: (n: number, state: string) => string;
  uncheckedLegend: string;
  legend: string;
  notMarked: string;
  showInText: string;
  showEvidence: (count: number) => string;
  showDetails: string;
  opinionNote: string;
  /** Heading above the passages quoted for a claim. */
  quotesHeading: string;
  /** Label of a replacement fact that has its own quoted passage. */
  correctionLabel: string;
  /** "Not enough evidence": search found nothing either way. */
  noEvidence: string;
  /** Any other state without quoted passages (e.g. sources differ, older checks). */
  noQuotesCited: string;
  searchYourself: string;
  searchTerm: string;
  quoteFound: string;
  dateUnknown: string;
  openQuote: (domain: string) => string;
  newTab: string;
  otherSources: string;
  foundSources: string;
  modelNotes: string;
  modelSummary: string;
  partialHint: string;
  sourcesFound: (n: number) => string;
  countChip: (state: string, n: number) => string;
  methodLink: string;
  newCheck: string;
  feedbackContext: string;
}

export const checkResultCopy: Record<AppLocale, CheckResultCopy> = {
  ru: {
    yourText: "Ваш текст",
    yourTextNote: "Утверждения отмечены линией и номером. Нажмите на фразу, чтобы увидеть, что о ней сказано в источниках.",
    claims: "Утверждения",
    claimNumber: n => `Утверждение ${n}`,
    markSuffix: (n, state) => `, утверждение ${n}: ${state}`,
    uncheckedLegend: "Без линии — не проверялось",
    legend: "Обозначения",
    notMarked: "Эту фразу не удалось отметить в тексте.",
    showInText: "Показать в тексте",
    showEvidence: count => `Цитаты из источников (${count})`,
    showDetails: "Подробнее",
    quotesHeading: "Что сказано в источниках",
    correctionLabel: "Исправление по источникам",
    opinionNote: "Это оценка или прогноз: проверяемого факта здесь нет.",
    noEvidence: "Поиск не нашёл фрагментов, которые прямо подтверждают или опровергают это утверждение. Это не значит, что оно ложно.",
    noQuotesCited: "ИИ-модель не привела цитат из источников для этого утверждения.",
    searchYourself: "Поискать самостоятельно",
    searchTerm: "первоисточник",
    quoteFound: "Этот фрагмент есть в тексте страницы, который получил поиск.",
    dateUnknown: "Дата публикации не получена",
    openQuote: domain => `Открыть страницу на ${domain}`,
    newTab: "(откроется в новой вкладке)",
    otherSources: "Другие найденные источники",
    foundSources: "Найденные источники",
    modelNotes: "Замечания ИИ-модели о тексте",
    modelSummary: "Общий вывод модели",
    partialHint: "Фразы без линии в разделе «Ваш текст» не проверялись.",
    sourcesFound: n => `Найдено источников: ${n}`,
    countChip: (state, n) => `${state}: ${n}`,
    methodLink: "Как это работает",
    newCheck: "Новая проверка",
    feedbackContext: "К сообщению будет добавлено:",
  },
  en: {
    yourText: "Your text",
    yourTextNote: "Claims are marked with a line and a number. Select a phrase to see what the sources say about it.",
    claims: "Claims",
    claimNumber: n => `Claim ${n}`,
    markSuffix: (n, state) => `, claim ${n}: ${state}`,
    uncheckedLegend: "No line: not checked",
    legend: "Key",
    notMarked: "This phrase could not be marked in the text.",
    showInText: "Show in text",
    showEvidence: count => `Source quotes (${count})`,
    showDetails: "Details",
    quotesHeading: "What the sources say",
    correctionLabel: "Correction based on sources",
    opinionNote: "This is a judgement or a forecast: there is no fact here to check.",
    noEvidence: "Search found no passages that directly support or contradict this claim. That does not mean it is false.",
    noQuotesCited: "The AI model cited no source passages for this claim.",
    searchYourself: "Search for yourself",
    searchTerm: "primary source",
    quoteFound: "This passage is in the page text that the search received.",
    dateUnknown: "Publication date not received",
    openQuote: domain => `Open the page on ${domain}`,
    newTab: "(opens in a new tab)",
    otherSources: "Other sources found",
    foundSources: "Sources found",
    modelNotes: "The AI model’s notes on the text",
    modelSummary: "The model’s summary",
    partialHint: "Phrases without a line in “Your text” were not checked.",
    sourcesFound: n => `Sources found: ${n}`,
    countChip: (state, n) => `${state}: ${n}`,
    methodLink: "How it works",
    newCheck: "New check",
    feedbackContext: "This will be added to your message:",
  },
  uz: {
    yourText: "Sizning matningiz",
    yourTextNote: "Da’volar chiziq va raqam bilan belgilangan. Manbalarda u haqda nima deyilganini ko‘rish uchun iborani bosing.",
    claims: "Da’volar",
    claimNumber: n => `${n}-da’vo`,
    markSuffix: (n, state) => `, ${n}-da’vo: ${state}`,
    uncheckedLegend: "Chiziqsiz — tekshirilmagan",
    legend: "Belgilar",
    notMarked: "Bu iborani matnda belgilab bo‘lmadi.",
    showInText: "Matnda ko‘rsatish",
    showEvidence: count => `Manbalardan iqtiboslar (${count})`,
    showDetails: "Batafsil",
    quotesHeading: "Manbalarda nima deyilgan",
    correctionLabel: "Manbalar asosida tuzatish",
    opinionNote: "Bu baho yoki bashorat: bu yerda tekshiriladigan fakt yo‘q.",
    noEvidence: "Qidiruv bu da’voni bevosita tasdiqlaydigan yoki rad etadigan parcha topmadi. Bu uning yolg‘onligini anglatmaydi.",
    noQuotesCited: "Sun’iy intellekt modeli bu da’vo uchun manbalardan iqtibos keltirmadi.",
    searchYourself: "O‘zingiz qidiring",
    searchTerm: "birlamchi manba",
    quoteFound: "Bu parcha qidiruv olgan sahifa matnida bor.",
    dateUnknown: "E’lon qilingan sana olinmadi",
    openQuote: domain => `Sahifani ${domain} saytida ochish`,
    newTab: "(yangi oynada ochiladi)",
    otherSources: "Topilgan boshqa manbalar",
    foundSources: "Topilgan manbalar",
    modelNotes: "Sun’iy intellekt modelining matn haqidagi izohlari",
    modelSummary: "Modelning umumiy xulosasi",
    partialHint: "“Sizning matningiz” bo‘limidagi chiziqsiz iboralar tekshirilmagan.",
    sourcesFound: n => `Topilgan manbalar: ${n}`,
    countChip: (state, n) => `${state}: ${n}`,
    methodLink: "Qanday ishlaydi",
    newCheck: "Yangi tekshiruv",
    feedbackContext: "Xabaringizga qo‘shiladi:",
  },
};
