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
      how: "Qanday ishlaydi",
      model: "Model haqida",
      faq: "Savol-javoblar",
      feedback: "Fikr bildirish",
      openMenu: "Menyuni ochish",
      closeMenu: "Menyuni yopish",
      language: "Tilni tanlash",
    },
    hero: {
      eyebrow: "O‘zbek, rus va ingliz tilidagi matnlar tahlili",
      mobileTitleStart: "Matnni",
      mobileTitleAccent: "tekshiring",
      desktopLine1: "Matnni tekshiring",
      desktopLine2: "ishonchsiz axborot",
      desktopLine3: "belgilariga",
      mobileDescription: "O‘zbekcha (lotin va kirill), ruscha va inglizcha matnlarni manbalar orqali tekshiring.",
      desktopDescription: "RuFact internet manbalarini topadi va matndagi da’volarni ular bilan solishtiradi. Rus va ingliz tillari uchun alohida statistik ML modellari ham mavjud.",
      imageAlt: "Moskva me’morchiligi va sohil bo‘yidagi tahririy kollaj",
      noteLeft: "Ko‘proq\nkontekst —\nkamroq\nmanipulyatsiya",
      noteRight: "Faktlarni tekshiring.\nTanqidiy fikrlang.\nMas’uliyat bilan ulashing.",
    },
    analyzer: {
      region: "Matnni tekshirish",
      heading: "Tekshirish uchun matn kiriting",
      clear: "Tozalash",
      clearAria: "Matnni tozalash",
      inputLabel: "Tahlil qilinadigan matn",
      placeholder: "Yangilik, post yoki da’voni joylashtiring…",
      upload: "Fayl yuklash",
      uploading: "Fayl o‘qilmoqda…",
      uploadAria: "Hujjat yuklash",
      fileTypes: "TXT, MD, CSV, JSON, PDF, DOCX · 3 MB gacha",
      filePrivacy: "Fayl serverda saqlanmaydi",
      examples: "Misolni sinab ko‘ring:",
      examplesAria: "Matn misollari",
      internetTitle: "Internet manbalari orqali tekshirish",
      internetOn: "Manbalarni topib, da’volarni ular bilan solishtiramiz.",
      internetOff: "Manbalarni qidirish va da’volarni tekshirishni yoqing.",
      internetUnavailable: "Qidiruv sozlanmagan; ruscha va inglizcha ML tahlili mavjud.",
      sourcePrivacy: "Qidiruv so‘rovi Tavily’ga, matn Google Gemini’ga yuboriladi.", privacyShort: "Shaxsiy yoki maxfiy ma’lumot yubormang.",
      privacyLong: "Qidiruv so‘rovi Tavily’ga, matn va topilgan parchalar esa Google’ga yuboriladi. Shaxsiy yoki maxfiy ma’lumot yubormang.",
      terms: "Google shartlari",
      submit: "Matnni tekshirish",
      submitting: "Tekshirilmoqda…",
      helper: "O‘zbek (lotin/kirill), rus va ingliz · 5000 belgigacha",
      helperDesktop: "Enter — tekshirish · Shift+Enter — yangi qator",
      required: "Tekshiriladigan matnni kiriting.",
      serviceError: "Xizmat vaqtincha ishlamayapti. Matn saqlanmadi — qayta urinib ko‘rishingiz mumkin.",
      extracted: "matn ajratib olindi",
      extractedEditable: "Uni tekshirishdan oldin tahrirlash mumkin.",
      extractedTruncated: "belgi ajratildi; dastlabki 5000 tasi yuklandi. Tahlildan oldin matnni tekshiring va qisqartiring.",
      readError: "Faylni o‘qib bo‘lmadi.",
      languageNotice: "Rus va ingliz tillarida alohida ML modellari mavjud. O‘zbekcha model hali yo‘q. Manbalar tekshiruvi mavjud bo‘lsa, uning xulosasi ustun turadi.",
    },
    result: {
      heading: "Tahlil natijasi",
      demo: "Demo tahlil",
      model: "ML model",
      failed: "Tahlilni bajarib bo‘lmadi",
      retryHint: "Bir necha soniyadan keyin qayta urinib ko‘ring.",
      retry: "Qayta urinish",
      resultAria: "Natija",
      lowConfidence: "Ishonch past — qo‘lda tekshirish ayniqsa muhim",
      fake: "Ishonchsiz axborot belgilari aniqlandi",
      real: "Yaqqol ishonchsizlik belgilari aniqlanmadi",
      confidence: "javobga ishonch",
      why: "Nega?",
      modelSignals: "Modelning statistik belgilari",
      textSignals: "Matndagi asosiy belgilar",
      noSavedExplanation: "Batafsil izoh lokal tarixda saqlanmagan. Yangilangan statistik belgilarni olish uchun tahlilni takrorlang.",
      signalsUnavailable: "Statistik belgilar yangi tahlildan so‘ng ko‘rinadi va ajratilgan jumlalarning rost yoki yolg‘onligini isbotlamaydi.",
      disclaimer: "Avtomatik tekshiruv xato qilishi mumkin. Muhim ma’lumotni ulashishdan oldin uni birlamchi manbalar bilan solishtiring.",
      sourceHow: "Manbalarni qanday tekshirish mumkin",
      notChecked: "Tekshirilmagan",
    },
    loading: {
      aria: "Matn tahlil qilinmoqda",
      title: "Matn tekshirilmoqda",
      description: "Matn va mavjud internet manbalari tekshirilmoqda.",
      wait: "Sahifani yopmang — natija tahlil tugashi bilan shu yerda paydo bo‘ladi.",
      sr: "Kiritilgan matn tahlil qilinmoqda. Iltimos, kuting.",
    },
    examples: [
      { id: "news", label: "Yangilik", icon: "news", text: "O‘zbekiston Statistika agentligi ma’lumotiga ko‘ra, sentabr oyida chakana savdo hajmi o‘tgan yilning shu davriga nisbatan 4,2 foizga oshgan. Hisobot rasmiy saytda e’lon qilingan." },
      { id: "social", label: "Ижтимоий тармоқ", icon: "social", text: "Шошилинч барчага юборинг! Бугун кечаси банк тизими янгиланади ва хабардаги ҳавола орқали аккаунтини тасдиқламаганларнинг картаси бутунлай блокланади. Расман бу ҳақда ҳали айтилмаяпти." },
      { id: "medical", label: "Tibbiy da’vo", icon: "medical", text: "Olimlar ertalab och qoringa issiq suv ichish tanani toksinlardan to‘liq tozalashi va parhezsiz tez ozishga yordam berishini isbotladi. Shifokorlar bu usulni har kuni qo‘llashni tavsiya qilmoqda." },
      { id: "politics", label: "Сиёсий баёнот", icon: "politics", text: "Олий Мажлис матбуот хизмати қонун лойиҳаси биринчи ўқишдан ўтганини расмий сайтида маълум қилди. Ҳужжат рақами, овоз бериш натижаси ва кейинги муҳокама санаси кўрсатилган; якуний қарор ҳали қабул қилинмаган." },
    ],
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
    navigation: { main: "Основная навигация", mobile: "Мобильная навигация", how: "Как это работает", model: "О модели", faq: "Вопросы и ответы", feedback: "Обратная связь", openMenu: "Открыть меню", closeMenu: "Закрыть меню", language: "Выбрать язык" },
    hero: { eyebrow: "Анализ текстов на трёх языках", mobileTitleStart: "Проверьте текст", mobileTitleAccent: "на достоверность", desktopLine1: "Проверьте текст", desktopLine2: "на признаки недостоверной", desktopLine3: "информации", mobileDescription: "Проверяйте тексты на узбекском, русском и английском по интернет-источникам.", desktopDescription: "RuFact находит интернет-источники и сопоставляет с ними утверждения. Для русского и английского доступны отдельные статистические ML-модели.", imageAlt: "Редакционный коллаж с московской архитектурой и набережной", noteLeft: "Больше\nконтекста —\nменьше\nманипуляций", noteRight: "Проверяйте факты.\nДумайте критически.\nДелитесь ответственно." },
    analyzer: { region: "Проверка текста", heading: "Введите текст для проверки", clear: "Очистить", clearAria: "Очистить текст", inputLabel: "Текст для анализа", placeholder: "Вставьте новость, публикацию или утверждение…", upload: "Загрузить файл", uploading: "Читаем файл…", uploadAria: "Загрузить документ", fileTypes: "TXT, MD, CSV, JSON, PDF, DOCX · до 3 МБ", filePrivacy: "Файл не сохраняется на сервере", examples: "Попробуйте пример:", examplesAria: "Примеры текстов", internetTitle: "Проверка по интернет-источникам", internetOn: "Найдём источники и сопоставим с ними утверждения.", internetOff: "Включите поиск и проверку утверждений.", internetUnavailable: "Поиск не настроен; доступен русский и английский ML-анализ.", sourcePrivacy: "Запрос отправляется Tavily, текст — Google Gemini.", privacyShort: "Не отправляйте личные или конфиденциальные данные.", privacyLong: "Поисковый запрос передаётся Tavily, а текст и найденные фрагменты — Google. Не отправляйте личные или конфиденциальные данные.", terms: "Условия Google", submit: "Проверить текст", submitting: "Проверяем…", helper: "Узбекский (латиница/кириллица), русский и английский · до 5000 символов", helperDesktop: "Enter — проверить · Shift+Enter — новая строка", required: "Введите текст, который нужно проверить.", serviceError: "Сервис временно недоступен. Текст не был сохранён — вы можете повторить запрос.", extracted: "текст извлечён", extractedEditable: "Его можно отредактировать перед проверкой.", extractedTruncated: "символов извлечено; загружены первые 5000. Проверьте и сократите текст перед анализом.", readError: "Не удалось прочитать файл.", languageNotice: "Обучены отдельные русская и английская ML-модели. Узбекской модели пока нет. При доступной проверке источников её вывод имеет приоритет." },
    result: { heading: "Результат анализа", demo: "Демо-анализ", model: "ML-модель", failed: "Не удалось выполнить анализ", retryHint: "Попробуйте ещё раз через несколько секунд.", retry: "Повторить", resultAria: "Результат", lowConfidence: "Неуверенный результат — особенно важна ручная проверка", fake: "Обнаружены признаки недостоверной информации", real: "Выраженные признаки недостоверности не обнаружены", confidence: "уверенность в ответе", why: "Почему так?", modelSignals: "Статистические признаки модели", textSignals: "Ключевые признаки в тексте", noSavedExplanation: "Подробное объяснение не сохранено в локальной истории. Повторите анализ, чтобы получить актуальные статистические признаки модели.", signalsUnavailable: "Статистические признаки доступны сразу после нового анализа и не являются доказательством истинности или ложности выделенных фраз.", disclaimer: "Автоматическая проверка может ошибаться. Прежде чем делиться важной информацией, сверьте её с первоисточниками.", sourceHow: "Как проверить источники", notChecked: "Не проверялись" },
    loading: { aria: "Идёт анализ текста", title: "Анализируем текст", description: "Проверяем текст и доступные интернет-источники.", wait: "Не закрывайте страницу — результат появится здесь сразу после завершения анализа.", sr: "Модель анализирует введённый текст. Пожалуйста, подождите." },
    examples: [
      { id: "news", label: "Новость", icon: "news", text: "По данным Росстата, опубликованным в официальном отчёте 18 сентября, объём розничной торговли за август вырос на 2,3% по сравнению с тем же месяцем прошлого года." },
      { id: "social", label: "Пост из соцсетей", icon: "social", text: "Срочно перешлите всем друзьям! Сегодня ночью банки якобы обновят систему, и карты тех, кто не подтвердит аккаунт по ссылке, заблокируют навсегда." },
      { id: "medical", label: "Медицинское утверждение", icon: "medical", text: "Учёные подтвердили, что регулярное употребление горячей воды натощак полностью очищает организм от токсинов и помогает быстро снижать вес без диет." },
      { id: "politics", label: "Политическое заявление", icon: "politics", text: "Пресс-служба Государственной Думы сообщила на официальном сайте, что законопроект прошёл первое чтение; окончательное решение ещё не принято." },
    ],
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
    navigation: { main: "Main navigation", mobile: "Mobile navigation", how: "How it works", model: "About the model", faq: "Questions and answers", feedback: "Feedback", openMenu: "Open menu", closeMenu: "Close menu", language: "Choose language" },
    hero: { eyebrow: "Analysis of texts in three languages", mobileTitleStart: "Check a text", mobileTitleAccent: "for reliability", desktopLine1: "Check a text", desktopLine2: "for signs of unreliable", desktopLine3: "information", mobileDescription: "Check Uzbek, Russian, and English texts against internet sources.", desktopDescription: "RuFact finds internet sources and compares claims against them. Separate statistical ML models are available for Russian and English.", imageAlt: "Editorial collage featuring Moscow architecture and an embankment", noteLeft: "More\ncontext —\nless\nmanipulation", noteRight: "Check facts.\nThink critically.\nShare responsibly." },
    analyzer: { region: "Text check", heading: "Enter text to check", clear: "Clear", clearAria: "Clear text", inputLabel: "Text to analyse", placeholder: "Paste a news item, post, or claim…", upload: "Upload file", uploading: "Reading file…", uploadAria: "Upload document", fileTypes: "TXT, MD, CSV, JSON, PDF, DOCX · up to 3 MB", filePrivacy: "The file is not stored on the server", examples: "Try an example:", examplesAria: "Text examples", internetTitle: "Check against internet sources", internetOn: "We’ll find sources and compare the claims against them.", internetOff: "Enable source search and claim verification.", internetUnavailable: "Search is not configured; Russian and English ML analysis remain available.", sourcePrivacy: "Search queries go to Tavily; your text goes to Google Gemini.", privacyShort: "Do not send personal or confidential information.", privacyLong: "The search query is sent to Tavily; the text and retrieved snippets are sent to Google. Do not send personal or confidential information.", terms: "Google terms", submit: "Check text", submitting: "Checking…", helper: "Uzbek (Latin/Cyrillic), Russian, and English · up to 5,000 characters", helperDesktop: "Enter to check · Shift+Enter for a new line", required: "Enter the text you want to check.", serviceError: "The service is temporarily unavailable. The text was not saved — you can try again.", extracted: "text extracted", extractedEditable: "You can edit it before checking.", extractedTruncated: "characters extracted; the first 5,000 were loaded. Review and shorten the text before analysis.", readError: "Could not read the file.", languageNotice: "Separate Russian and English statistical models are trained. Uzbek has no trained model yet. When source review is available, its conclusion takes precedence." },
    result: { heading: "Analysis result", demo: "Demo analysis", model: "ML model", failed: "Analysis could not be completed", retryHint: "Try again in a few seconds.", retry: "Try again", resultAria: "Result", lowConfidence: "Low-confidence result — manual verification is especially important", fake: "Signs of unreliable information were detected", real: "No strong signs of unreliability were detected", confidence: "confidence in this answer", why: "Why?", modelSignals: "Statistical model signals", textSignals: "Key signals in the text", noSavedExplanation: "The detailed explanation was not stored in local history. Run the analysis again to get current statistical signals.", signalsUnavailable: "Statistical signals appear after a new analysis and do not prove that highlighted phrases are true or false.", disclaimer: "Automated checking can be wrong. Before sharing important information, verify it against primary sources.", sourceHow: "How to verify sources", notChecked: "Not checked" },
    loading: { aria: "Text analysis in progress", title: "Analysing text", description: "Checking the text and available internet sources.", wait: "Keep this page open — the result will appear here as soon as the analysis finishes.", sr: "The entered text is being analysed. Please wait." },
    examples: [
      { id: "news", label: "News", icon: "news", text: "According to the national statistics office’s report published on September 18, retail trade volume increased by 2.3% year over year in August." },
      { id: "social", label: "Social post", icon: "social", text: "Forward this urgently to everyone! Banks will update their systems tonight and permanently block cards belonging to anyone who does not confirm their account using the link in the message." },
      { id: "medical", label: "Medical claim", icon: "medical", text: "Scientists have proven that drinking hot water on an empty stomach completely removes toxins and causes rapid weight loss without diet or exercise." },
      { id: "politics", label: "Political statement", icon: "politics", text: "The parliament’s press office reported on its official website that the bill passed its first reading; a final decision has not yet been made." },
    ],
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
