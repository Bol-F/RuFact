import { supportCopy } from "./support-copy.ts";

export const SUPPORTED_LOCALES = ["uz", "ru", "en"] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = "uz";

export const localeTags: Record<AppLocale, string> = {
  uz: "uz-Latn-UZ",
  ru: "ru-RU",
  en: "en-GB",
};

export const languageNames: Record<AppLocale, string> = {
  uz: "O‘zbekcha",
  ru: "Русский",
  en: "English",
};

const translations = {
  uz: {
    support: supportCopy.uz,
    emptyResult: { description: "Matn kiriting yoki fayl yuklang. Tekshirish natijasi va topilgan manbalar shu yerda ko‘rinadi." },
    navigation: {
      main: "Asosiy navigatsiya",
      mobile: "Mobil navigatsiya",
      model: "Model haqida",
      faq: "Savol-javoblar",
      feedback: "Fikr bildirish",
      openMenu: "Menyuni ochish",
      closeMenu: "Menyuni yopish",
      language: "Tilni tanlash",
    },
    analyzer: {
      region: "Matnni tekshirish",
      clear: "Tozalash",
      clearAria: "Matnni tozalash",
      inputLabel: "Tahlil qilinadigan matn",
      placeholder: "Yangilik, post yoki da’voni joylashtiring…",
      upload: "Fayl yuklash",
      uploading: "Fayl o‘qilmoqda…",
      uploadAria: "Hujjat yuklash",
      fileTypes: "TXT, MD, CSV, JSON, PDF, DOCX · 3 MB gacha",
      filePrivacy: "Fayl serverda saqlanmaydi",
      internetUnavailable: "Qidiruv sozlanmagan; ruscha va inglizcha ML tahlili mavjud.",
      sourcePrivacy: "Qidiruv so‘rovi Tavily’ga, matn Google Gemini’ga yuboriladi.", privacyShort: "Shaxsiy yoki maxfiy ma’lumot yubormang.",
      terms: "Google shartlari",
      submit: "Matnni tekshirish",
      submitting: "Tekshirilmoqda…",
      helper: "O‘zbek (lotin/kirill), rus va ingliz · 5000 belgigacha",
      helperDesktop: "Enter — tekshirish · Shift+Enter — yangi qator",
      required: "Tekshiriladigan matnni kiriting.",
      extracted: "matn ajratib olindi",
      extractedEditable: "Uni tekshirishdan oldin tahrirlash mumkin.",
      extractedTruncated: "belgi ajratildi; dastlabki 5000 tasi yuklandi. Tahlildan oldin matnni tekshiring va qisqartiring.",
      readError: "Faylni o‘qib bo‘lmadi.",
    },
    result: {
      heading: "Tahlil natijasi",
      demo: "Demo tahlil",
      retry: "Qayta urinish",
      resultAria: "Natija",
      why: "Nega?",
      disclaimer: "Avtomatik tekshiruv xato qilishi mumkin. Muhim ma’lumotni ulashishdan oldin uni birlamchi manbalar bilan solishtiring.",
    },
    loading: {
      title: "Matn tekshirilmoqda",
      wait: "Sahifani yopmang — natija tahlil tugashi bilan shu yerda paydo bo‘ladi.",
    },
    faq: {
      title: "Muhim savollarga qisqa javoblar",
      intro: "Avtomatik tekshiruvni professional faktcheking bilan adashtirmaslik uchun.",
      items: [
        { question: "Nega natijada foiz yo‘q?", answer: "Statistik model foizi matn uslubini baholardi, da’voning to‘g‘ri bo‘lish ehtimolini emas. Shuning uchun xulosa faqat manbalar va tekshirilgan iqtiboslarga tayanadi. Ruscha va inglizcha modellar ko‘rsatkichlari tizim haqidagi sahifada keltirilgan." },
        { question: "RuFact internetdagi faktlarni tekshiradimi?", answer: "Internet tekshiruvi yoqilganda Tavily manbalarni topadi, Gemini esa da’volarni topilgan parchalar bilan solishtiradi va havolalarni ko‘rsatadi. Matn faqat O‘zbekiston haqida bo‘lsa, qidiruv president.uz, gov.uz, lex.uz, kun.uz, daryo.uz, cbu.uz va stat.uz saytlarini yuqoriroq qo‘yadi; boshqa mavzularda bularga un.org, who.int, worldbank.org, reuters.com, apnews.com va bbc.com ham qo‘shiladi. Bu matnning tiliga bog‘liq emas. Tekshiruvdan oldin mavzu tanlansa, shu soha saytlari ham qo‘shilishi mumkin. Internetning boshqa saytlarida ham qidiradi. Muhim manbalarni baribir ochib, kontekstini tekshiring." },
        { question: "O‘zbek kirill yozuvi qo‘llab-quvvatlanadimi?", answer: "Ha. O‘zbekcha matn lotin yoki kirill alifbosida bo‘lishi mumkin. Manba qidiruvi ikkala yozuvdagi so‘rovlarni qabul qiladi." },
        { question: "Matnim qayerda saqlanadi?", storage: true, answer: "Hisobga kirmasangiz, matn serverda saqlanmaydi. Brauzer tarixi sukut bo‘yicha o‘chirilgan, yoqsangiz, tekshiruvlar shu brauzerda 30 kun turadi. Hisobga kirsangiz, tekshirgan matnlaringiz va AI chat suhbatlaringiz shifrlangan holda serverda ham 30 kun saqlanadi va sayt egasi ularni o‘qiy oladi. Buni hisob sahifasida o‘chirib qo‘yishingiz mumkin. Yuklangan faylning o‘zi serverda saqlanmaydi. Tekshirish uchun matn Tavily va Google Gemini xizmatlariga yuboriladi. Batafsil: sahifa pastidagi “Maxfiylik siyosati”." },
      ],
    },
    footer: {
      tagline: "Yangiliklarni ongli o‘qish uchun ta’limiy vosita.",
      navigation: "Pastki navigatsiya",
      privacy: "Maxfiylik siyosati",
      check: "Matnni tekshirish",
    },
  },
  ru: {
    support: supportCopy.ru,
    emptyResult: { description: "Введите текст или загрузите файл. Результат и найденные источники появятся здесь после проверки." },
    navigation: { main: "Основная навигация", mobile: "Мобильная навигация", model: "О модели", faq: "Вопросы и ответы", feedback: "Обратная связь", openMenu: "Открыть меню", closeMenu: "Закрыть меню", language: "Выбрать язык" },
    analyzer: { region: "Проверка текста", clear: "Очистить", clearAria: "Очистить текст", inputLabel: "Текст для анализа", placeholder: "Вставьте новость, публикацию или утверждение…", upload: "Загрузить файл", uploading: "Читаем файл…", uploadAria: "Загрузить документ", fileTypes: "TXT, MD, CSV, JSON, PDF, DOCX · до 3 МБ", filePrivacy: "Файл не сохраняется на сервере", internetUnavailable: "Поиск не настроен; доступен русский и английский ML-анализ.", sourcePrivacy: "Запрос отправляется Tavily, текст — Google Gemini.", privacyShort: "Не отправляйте личные или конфиденциальные данные.", terms: "Условия Google", submit: "Проверить текст", submitting: "Проверяем…", helper: "Узбекский (латиница/кириллица), русский и английский · до 5000 символов", helperDesktop: "Enter — проверить · Shift+Enter — новая строка", required: "Введите текст, который нужно проверить.", extracted: "текст извлечён", extractedEditable: "Его можно отредактировать перед проверкой.", extractedTruncated: "символов извлечено; загружены первые 5000. Проверьте и сократите текст перед анализом.", readError: "Не удалось прочитать файл.",},
    result: { heading: "Результат анализа", demo: "Демо-анализ", retry: "Повторить", resultAria: "Результат", why: "Почему так?", disclaimer: "Автоматическая проверка может ошибаться. Прежде чем делиться важной информацией, сверьте её с первоисточниками.",},
    loading: { title: "Анализируем текст", wait: "Не закрывайте страницу — результат появится здесь сразу после завершения анализа.",},
    faq: { title: "Коротко о главном", intro: "Ответы помогают не перепутать автоматическую проверку с профессиональным фактчекингом.", items: [
      { question: "Почему в результате нет процента?", answer: "Процент статистической модели оценивал стиль текста, а не вероятность того, что утверждение верно. Поэтому вывод строится только по источникам и проверенным цитатам. Метрики русской и английской моделей приведены на странице о системе." },
      { question: "RuFact проверяет факты в интернете?", answer: "При включённой интернет-проверке Tavily находит источники, а Gemini сопоставляет утверждения с найденными фрагментами и показывает ссылки. Если текст только об Узбекистане, поиск ставит выше president.uz, gov.uz, lex.uz, kun.uz, daryo.uz, cbu.uz и stat.uz; для других тем — эти же сайты, а также un.org, who.int, worldbank.org, reuters.com, apnews.com и bbc.com. От языка текста это не зависит. Если перед проверкой выбрать тему, могут добавиться сайты этой области. Другие сайты тоже просматриваются. Важные источники всё равно нужно открыть и проверить в контексте." },
      { question: "Поддерживается узбекская кириллица?", answer: "Да. Узбекский текст можно вводить как латиницей, так и кириллицей. Поиск источников принимает обе письменности." },
      { question: "Где хранится мой текст?", storage: true, answer: "Если вы не вошли в аккаунт, текст на сервере не сохраняется. История в браузере по умолчанию выключена, а после включения проверки лежат в этом браузере 30 дней. Если вы вошли, проверенные тексты и разговоры в AI-чате хранятся и на сервере, 30 дней в зашифрованном виде, и их может прочитать владелец сайта. Выключить это можно на странице аккаунта. Сам загруженный файл на сервере не сохраняется. Для проверки текст отправляется сервисам Tavily и Google Gemini. Подробнее: «Политика конфиденциальности» внизу страницы." },
    ] },
    footer: { tagline: "Образовательный инструмент для осознанного чтения новостей.", navigation: "Навигация в подвале", privacy: "Политика конфиденциальности", check: "Проверить текст" },
  },
  en: {
    support: supportCopy.en,
    emptyResult: { description: "Enter text or upload a file. Your result and retrieved sources will appear here after checking." },
    navigation: { main: "Main navigation", mobile: "Mobile navigation", model: "About the model", faq: "Questions and answers", feedback: "Feedback", openMenu: "Open menu", closeMenu: "Close menu", language: "Choose language" },
    analyzer: { region: "Text check", clear: "Clear", clearAria: "Clear text", inputLabel: "Text to analyse", placeholder: "Paste a news item, post, or claim…", upload: "Upload file", uploading: "Reading file…", uploadAria: "Upload document", fileTypes: "TXT, MD, CSV, JSON, PDF, DOCX · up to 3 MB", filePrivacy: "The file is not stored on the server", internetUnavailable: "Search is not configured; Russian and English ML analysis remain available.", sourcePrivacy: "Search queries go to Tavily; your text goes to Google Gemini.", privacyShort: "Do not send personal or confidential information.", terms: "Google terms", submit: "Check text", submitting: "Checking…", helper: "Uzbek (Latin/Cyrillic), Russian, and English · up to 5,000 characters", helperDesktop: "Enter to check · Shift+Enter for a new line", required: "Enter the text you want to check.", extracted: "text extracted", extractedEditable: "You can edit it before checking.", extractedTruncated: "characters extracted; the first 5,000 were loaded. Review and shorten the text before analysis.", readError: "Could not read the file.",},
    result: { heading: "Analysis result", demo: "Demo analysis", retry: "Try again", resultAria: "Result", why: "Why?", disclaimer: "Automated checking can be wrong. Before sharing important information, verify it against primary sources.",},
    loading: { title: "Analysing text", wait: "Keep this page open — the result will appear here as soon as the analysis finishes.",},
    faq: { title: "The essentials", intro: "Answers that keep an automated check separate from professional fact-checking.", items: [
      { question: "Why is there no percentage in the result?", answer: "The statistical model’s percentage rated the writing style, not the probability that a claim is true. Conclusions are therefore based only on sources and checked quotations. Russian and English model metrics are listed on the model-info page." },
      { question: "Does RuFact check facts online?", answer: "When internet verification is enabled, Tavily finds sources and Gemini compares claims with retrieved passages and displays links. For a text only about Uzbekistan, search ranks president.uz, gov.uz, lex.uz, kun.uz, daryo.uz, cbu.uz and stat.uz higher; for other subjects, the same sites plus un.org, who.int, worldbank.org, reuters.com, apnews.com and bbc.com. This does not depend on the language of the text. If you choose a topic before the check, sites of that field may be added. Other sites are searched too. You should still open important sources and check their context." },
      { question: "Is Uzbek Cyrillic supported?", answer: "Yes. Uzbek text may be entered in either Latin or Cyrillic script. Source search accepts both scripts." },
      { question: "Where is my text stored?", storage: true, answer: "If you are not signed in, the text is not stored on the server. History in the browser is off by default; when you switch it on, checks stay in this browser for 30 days. If you are signed in, your checked texts and AI chats are also kept on the server, encrypted, for 30 days, and the site’s owner can read them. You can switch that off on the account page. Uploaded files themselves are not stored. For a check, the text is sent to Tavily and Google Gemini. For details, see “Privacy policy” at the bottom of the page." },
    ] },
    footer: { tagline: "An educational tool for more thoughtful news reading.", navigation: "Footer navigation", privacy: "Privacy policy", check: "Check text" },
  },
} as const;

export function getTranslations(locale: AppLocale) {
  return translations[locale];
}

export function isAppLocale(value: unknown): value is AppLocale {
  return typeof value === "string" && SUPPORTED_LOCALES.includes(value as AppLocale);
}
