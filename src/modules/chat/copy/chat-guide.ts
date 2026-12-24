import type { ChatPage } from "../domain/chat.ts";
import { getTranslations, type AppLocale } from "../../../../lib/i18n.ts";

/**
 * Everything the helper knows about RuFact. A question typed exactly as below is answered from here without a model;
 * any other question about the site goes to the model with this guide as its only source of facts.
 * Keep it true to the site: when a page, a limit or a command changes, change it here too.
 */
export interface GuideEntry { question: string; answer: string; pages: readonly ChatPage[]; /** Said in the Telegram bot instead of `answer`. */ bot?: string }

const entries: Record<AppLocale, readonly GuideEntry[]> = {
  en: [
    { question: "How do I check a text?", pages: ["check"], answer: "Open the check page and paste a news item, a post or a claim (up to 5,000 characters), or upload a file: TXT, MD, CSV, JSON, PDF or DOCX, up to 3 MB. Then press “Check text”. RuFact finds sources on the internet and compares each claim with them. In Telegram, send or forward the text to @RuFact_bot.",
      bot: "Send /check and then your text (up to 5,000 characters), or forward a message: a forwarded message is checked even in this chat. RuFact finds sources on the internet and compares each claim with them. To check a file, open the website." },
    { question: "What do the results mean?", pages: ["how"], answer: "“Sources support the claim”: the sources found say the same thing.\n“The claim is contradicted by sources”: they say something different.\n“Not enough evidence for a conclusion”: the search found no passage that settles it. This does not mean the claim is false.\nOpen the links and read the quotes before you decide." },
    { question: "How do I use the Telegram bot?", pages: [], answer: "Open @RuFact_bot and send or forward a text: the bot checks it against sources. Commands: /check turns on checking, /chat opens this helper, /uz, /ru and /en set the language of the answers, /privacy explains privacy, /forget deletes your settings and chat context." },
    { question: "How do I change the language or the look?", pages: ["settings"], answer: "The language button is at the top of every page. The theme, font, text size, search topic and the panda are in Settings. Your choice is kept in this browser." },
    { question: "How do I keep my history?", pages: ["account"], answer: "Sign in with Telegram, then switch history on yourself on the account page. Checked texts and chats are kept there for 30 days, and you can delete them at any time. History is off until you switch it on." },
    { question: "What can I check?", pages: ["check"], answer: "Only text: typed, pasted, or taken from an uploaded file on the website. The Telegram bot reads messages, forwarded posts and the caption under a photo or video. RuFact does not listen to voice messages or video, and does not read text inside pictures." },
    { question: "How do I delete my history?", pages: ["settings", "account"], answer: "History kept in this browser: Settings, “Check history”, “Delete all history”. History kept in your account: the account page, where you can delete one item or switch history off, which deletes everything. The bot’s /forget command deletes only the bot’s settings and chat context." },
    { question: "Is this chat saved?", pages: ["account"], answer: "On the website the chat stays in this browser tab until you press “End chat” or close the tab. If you are signed in and switched account history on, it is also kept on the server for 30 days. In Telegram the last three questions and answers are kept until 30 minutes pass without a message." },
    { question: "Is there a limit on checks?", pages: ["plans"], answer: "Yes. The number of source checks is limited per day and every few minutes, because RuFact uses free services. Questions this helper answers with AI have a daily limit of their own. There is also a daily limit on all requests from one account or one network. When a limit is reached, try again later. The plans page describes plans with more checks." },
    { question: "Can RuFact be wrong?", pages: ["how"], answer: "Yes. An AI model compares the claims with the sources found, and it can make mistakes or miss a source. Check important facts in the original source." },
    { question: "How do I report a mistake?", pages: [], answer: "Use “Feedback”: the button is at the top of the page, and on a phone it is in the menu. Do not include personal data." },
  ],
  ru: [
    { question: "Как проверить текст?", pages: ["check"], answer: "Откройте страницу проверки и вставьте новость, пост или утверждение (до 5000 символов) либо загрузите файл: TXT, MD, CSV, JSON, PDF или DOCX, до 3 МБ. Затем нажмите «Проверить текст». RuFact найдёт источники в интернете и сравнит с ними каждое утверждение. В Telegram отправьте или перешлите текст боту @RuFact_bot.",
      bot: "Отправьте /check и затем текст (до 5000 символов) или перешлите сообщение: пересланное проверяется даже в этом чате. RuFact найдёт источники в интернете и сравнит с ними каждое утверждение. Чтобы проверить файл, откройте сайт." },
    { question: "Что означают результаты?", pages: ["how"], answer: "«Источники подтверждают утверждение»: найденные источники говорят то же самое.\n«Утверждение противоречит источникам»: они говорят другое.\n«Недостаточно данных для вывода»: поиск не нашёл фрагмента, который решает вопрос. Это не значит, что утверждение ложно.\nОткройте ссылки и прочитайте цитаты, прежде чем делать вывод." },
    { question: "Как пользоваться Telegram-ботом?", pages: [], answer: "Откройте @RuFact_bot и отправьте или перешлите текст: бот сверит его с источниками. Команды: /check включает проверку, /chat открывает этого помощника, /uz, /ru и /en задают язык ответов, /privacy рассказывает о конфиденциальности, /forget удаляет настройки и контекст чата." },
    { question: "Как сменить язык или оформление?", pages: ["settings"], answer: "Кнопка языка есть вверху каждой страницы. Тема, шрифт, размер текста, тема поиска и панда находятся в настройках. Выбор хранится в этом браузере." },
    { question: "Как сохранить историю?", pages: ["account"], answer: "Войдите через Telegram, затем сами включите историю на странице аккаунта. Проверенные тексты и разговоры хранятся там 30 дней, их можно удалить в любой момент. Пока вы не включите историю, она выключена." },
    { question: "Что можно проверить?", pages: ["check"], answer: "Только текст: набранный, вставленный или взятый из загруженного на сайте файла. Telegram-бот читает сообщения, пересланные посты и подпись под фото или видео. RuFact не слушает голосовые сообщения и видео и не читает текст на картинках." },
    { question: "Как удалить историю?", pages: ["settings", "account"], answer: "История в этом браузере: «Настройки», раздел «История проверок», «Удалить всю историю». История в аккаунте: страница аккаунта, там можно удалить одну запись или выключить историю, тогда удалится всё. Команда бота /forget удаляет только настройки бота и контекст чата." },
    { question: "Сохраняется ли этот чат?", pages: ["account"], answer: "На сайте разговор остаётся в этой вкладке браузера, пока вы не завершите чат или не закроете вкладку. Если вы вошли и включили историю аккаунта, он также хранится на сервере 30 дней. В Telegram последние три вопроса и ответа хранятся, пока не пройдёт 30 минут без сообщений." },
    { question: "Есть ли лимит проверок?", pages: ["plans"], answer: "Да. Число проверок по источникам ограничено на день и на каждые несколько минут, потому что RuFact работает на бесплатных сервисах. У вопросов, на которые помощник отвечает с помощью ИИ, свой дневной лимит. Есть и дневной лимит на все запросы с одного аккаунта или из одной сети. Если лимит исчерпан, попробуйте позже. Тарифы с большим числом проверок описаны на странице тарифов." },
    { question: "Может ли RuFact ошибаться?", pages: ["how"], answer: "Да. Утверждения с найденными источниками сравнивает ИИ-модель, она может ошибиться или не найти нужный источник. Важные факты проверяйте в первоисточнике." },
    { question: "Как сообщить об ошибке?", pages: [], answer: "Через «Обратную связь»: кнопка вверху страницы, на телефоне она в меню. Не указывайте личные данные." },
  ],
  uz: [
    { question: "Matnni qanday tekshiraman?", pages: ["check"], answer: "Tekshirish sahifasini oching va yangilik, post yoki da’voni joylang (5000 belgigacha) yoki fayl yuklang: TXT, MD, CSV, JSON, PDF yoki DOCX, 3 MB gacha. So‘ng “Matnni tekshirish” tugmasini bosing. RuFact internetdan manbalarni topadi va har bir da’voni ular bilan solishtiradi. Telegram’da matnni @RuFact_bot ga yuboring yoki forward qiling.",
      bot: "/check yuboring, keyin matnni yozing (5000 belgigacha) yoki xabarni forward qiling: forward qilingan xabar shu chatda ham tekshiriladi. RuFact internetdan manbalarni topadi va har bir da’voni ular bilan solishtiradi. Faylni tekshirish uchun saytni oching." },
    { question: "Natijalar nimani anglatadi?", pages: ["how"], answer: "“Manbalar da’voni tasdiqlaydi”: topilgan manbalarda ham shunday deyilgan.\n“Da’vo manbalarga zid”: manbalarda boshqacha deyilgan.\n“Xulosa uchun dalillar yetarli emas”: qidiruv masalani hal qiladigan parcha topmadi. Bu da’vo yolg‘on degani emas.\nXulosa qilishdan oldin havolalarni ochib, iqtiboslarni o‘qing." },
    { question: "Telegram botdan qanday foydalanaman?", pages: [], answer: "@RuFact_bot ni oching va matn yuboring yoki forward qiling: bot uni manbalar bilan solishtiradi. Buyruqlar: /check tekshirishni yoqadi, /chat shu yordamchini ochadi, /uz, /ru va /en javob tilini tanlaydi, /privacy maxfiylik haqida, /forget sozlamalar va chat kontekstini o‘chiradi." },
    { question: "Til yoki ko‘rinishni qanday o‘zgartiraman?", pages: ["settings"], answer: "Til tugmasi har bir sahifaning tepasida. Rang sxemasi, shrift, matn o‘lchami, qidiruv yo‘nalishi va panda sozlamalarda. Tanlovingiz shu brauzerda saqlanadi." },
    { question: "Tarixni qanday saqlayman?", pages: ["account"], answer: "Telegram orqali kiring, so‘ng hisob sahifasida tarixni o‘zingiz yoqing. Tekshirilgan matnlar va suhbatlar u yerda 30 kun saqlanadi, ularni istalgan payt o‘chirishingiz mumkin. O‘zingiz yoqmaguningizcha tarix o‘chirilgan bo‘ladi." },
    { question: "Nimani tekshirish mumkin?", pages: ["check"], answer: "Faqat matnni: yozilgan, joylangan yoki saytga yuklangan fayldan olingan matnni. Telegram bot xabarlar, forward qilingan postlar va rasm yoki video ostidagi izohni o‘qiydi. RuFact ovozli xabar va videoni tinglamaydi, rasm ichidagi matnni ham o‘qimaydi." },
    { question: "Tarixni qanday o‘chiraman?", pages: ["settings", "account"], answer: "Shu brauzerdagi tarix: “Sozlamalar”, “Tekshiruvlar tarixi”, “Barcha tarixni o‘chirish”. Hisobdagi tarix: hisob sahifasi, u yerda bitta yozuvni o‘chirish yoki tarixni butunlay o‘chirib qo‘yish mumkin, shunda hammasi o‘chadi. Botdagi /forget faqat bot sozlamalari va chat kontekstini o‘chiradi." },
    { question: "Bu chat saqlanadimi?", pages: ["account"], answer: "Saytda suhbat chatni tugatmaguningizcha yoki oynani yopmaguningizcha shu brauzer oynasida turadi. Hisobingizga kirib, tarixni yoqqan bo‘lsangiz, u serverda ham 30 kun saqlanadi. Telegram’da oxirgi uchta savol va javob 30 daqiqa xabar bo‘lmaguncha saqlanadi." },
    { question: "Tekshirishlar soni cheklanganmi?", pages: ["plans"], answer: "Ha. Manbalar bo‘yicha tekshirishlar soni bir kunga va har bir necha daqiqaga cheklangan, chunki RuFact bepul xizmatlardan foydalanadi. Yordamchi sun’iy intellekt bilan javob beradigan savollarning o‘z kunlik limiti bor. Bitta hisob yoki bitta tarmoqdan keladigan barcha so‘rovlar uchun ham kunlik limit bor. Limit tugasa, keyinroq urinib ko‘ring. Ko‘proq tekshirish beradigan tariflar tariflar sahifasida yozilgan." },
    { question: "RuFact xato qilishi mumkinmi?", pages: ["how"], answer: "Ha. Da’volarni topilgan manbalar bilan sun’iy intellekt modeli solishtiradi, u xato qilishi yoki kerakli manbani topmasligi mumkin. Muhim faktlarni asl manbada tekshiring." },
    { question: "Xato haqida qanday xabar beraman?", pages: [], answer: "“Fikr bildirish” orqali: tugma sahifa tepasida, telefonda esa menyuda. Shaxsiy ma’lumot yozmang." },
  ],
};

/** Where a text sent to the bot is kept. The website's answer speaks about this browser, which the bot does not have. */
const botStorage: Record<AppLocale, string> = {
  en: "The bot keeps the last three questions and answers of this chat until 30 minutes pass without a message; /new or /stop deletes them at once. A finished answer can be kept for up to 24 hours in case Telegram asks for it again. Telegram keeps messages under its own rules. /privacy has the details.",
  ru: "Бот хранит последние три вопроса и ответа этого чата, пока не пройдёт 30 минут без сообщений; /new или /stop удаляет их сразу. Готовый ответ может храниться до 24 часов на случай повторной доставки. Telegram хранит сообщения по своим правилам. Подробности: /privacy.",
  uz: "Bot shu chatdagi oxirgi uchta savol va javobni 30 daqiqa xabar bo‘lmaguncha saqlaydi; /new yoki /stop ularni darhol o‘chiradi. Tayyor javob qayta yetkazish uchun 24 soatgacha saqlanishi mumkin. Telegram xabarlarni o‘z qoidalariga ko‘ra saqlaydi. Batafsil: /privacy.",
};

export function chatGuide(locale: AppLocale, surface: "web" | "telegram" = "web"): GuideEntry[] {
  // The questions-and-answers page is part of the guide, so both always say the same.
  const site: GuideEntry[] = getTranslations(locale).faq.items.map(item => ({
    ...item, pages: ["faq"] as const, ...(item.answer.includes("localStorage") ? { bot: botStorage[locale] } : {}),
  }));
  return [...entries[locale], ...site].map(item => surface === "telegram" && item.bot ? { ...item, answer: item.bot } : item);
}
