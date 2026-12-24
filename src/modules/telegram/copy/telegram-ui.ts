import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { STARS_AMOUNTS, STARS_MIN_AMOUNT, STARS_MAX_AMOUNT, isStarsAmount } from "#src/modules/billing/domain/support.ts";

export const telegramUi = {
  uz: { chatUnavailable: "Yordamchi hozir javob bera olmadi. Keyinroq qayta urinib ko‘ring yoki matnni tekshirish uchun /check yuboring.", check: "🔎 Matnni tekshirish", chat: "💬 AI chat", language: "🌐 Til / Language", help: "❔ Yordam", clear: "🧹 Yangi suhbat", stop: "⏹ Chatni tugatish", stopped: "⏹ Chat tugatildi, kontekst o‘chirildi. Endi matnni tekshirish rejimidasiz. /chat — qayta boshlash.", choose: "🌐 Javob tilini tanlang", checkMode: "🔎 Tekshirish rejimi\n\nMatn yuboring yoki xabarni forward qiling. Men manbalarni topib, da’volarni solishtiraman.", chatMode: "💬 RuFact AI chat\n\nMen RuFact’dan foydalanishda yordam beraman: qanday tekshirish, natija nimani anglatishi, nima qayerda. Rostmi yoki yolg‘onmi, bilish uchun /check. Davomiy savollarni yozavering — har safar /chat kerak emas.\n\nChat siz /stop yoki /check tanlamaguningizcha faol. Oxirgi 3 savol-javob 30 daqiqa harakatsizlikdan keyin o‘chadi, lekin chat rejimi qoladi. /new — yangi suhbat. Forward qilingan xabarlar chatda ham manbalar bo‘yicha tekshiriladi. Shaxsiy ma’lumot yubormang.", cleared: "🧹 Yangi suhbat boshlandi. Savolingizni yozing — chat faol.", typing: "Savol yoki davomiy savol yozing…", chatTitle: "RuFact · AI yordamchi" },
  ru: { chatUnavailable: "Помощник сейчас не может ответить. Попробуйте позже или отправьте /check, чтобы проверить текст.", check: "🔎 Проверить текст", chat: "💬 AI-чат", language: "🌐 Язык / Language", help: "❔ Помощь", clear: "🧹 Новый разговор", stop: "⏹ Завершить чат", stopped: "⏹ Чат завершён, контекст удалён. Теперь можно прислать текст для проверки. /chat — начать снова.", choose: "🌐 Выберите язык ответа", checkMode: "🔎 Режим проверки\n\nПришлите текст или перешлите сообщение. Я найду источники и сопоставлю утверждения.", chatMode: "💬 AI-чат RuFact\n\nПомогаю пользоваться RuFact: как проверить текст, что означает результат, где что находится. Узнать, правда ли что-то, — /check. Уточнения пишите просто так, повторять /chat не нужно.\n\nЧат активен, пока вы не выберете /stop или /check. Последние 3 пары сообщений удаляются через 30 минут бездействия, но режим чата остаётся. /new — новый разговор. Пересланные сообщения и в чате проверяются по источникам. Не отправляйте личные данные.", cleared: "🧹 Начат новый разговор. Напишите вопрос — чат остаётся активным.", typing: "Напишите вопрос или уточнение…", chatTitle: "RuFact · AI-помощник" },
  en: { chatUnavailable: "The helper can’t answer right now. Please try later, or send /check to check a text.", check: "🔎 Check text", chat: "💬 AI chat", language: "🌐 Language", help: "❔ Help", clear: "🧹 New conversation", stop: "⏹ End chat", stopped: "⏹ Chat ended and context cleared. You’re in fact-check mode. /chat — start again.", choose: "🌐 Choose a response language", checkMode: "🔎 Fact-check mode\n\nSend text or forward a message. I’ll find sources and compare its claims.", chatMode: "💬 RuFact AI chat\n\nI help you use RuFact: how to check a text, what a result means, where things are. To find out whether something is true, use /check. Just keep typing follow-ups — no need to repeat /chat.\n\nChat stays active until you select /stop or /check. The last 3 exchanges expire after 30 minutes of inactivity, but chat mode stays on. /new — new conversation. Forwarded messages are checked against sources even in chat. Don’t send personal data.", cleared: "🧹 New conversation started. Send a question — chat is still active.", typing: "Type a question or follow-up…", chatTitle: "RuFact · AI assistant" },
};

/** The bot answers nothing else before this. `{url}` is the privacy policy on the website. */
export const telegramAgreementCopy = {
  uz: {
    ask: "RuFact — matn va manbalarni tekshirish\n\nBoshlashdan oldin maxfiylik siyosatiga rozi bo‘ling. Qisqacha: matnlaringiz tekshirish uchun Tavily va Google Gemini’ga yuboriladi. Botdagi tekshiruv va chat vaqti Telegram ID, ismingiz va @username bilan saqlanadi, sayt egasi uni ko‘ra oladi.\n\nTo‘liq matn: {url}\n\nPastdagi tugmani bosing yoki /agree yuboring. Ungacha bot matnlarni tekshirmaydi.",
    button: "✅ Maxfiylik siyosatiga roziman",
    done: "✅ Rahmat, bot tayyor\n\nMatn yuboring yoki xabarni forward qiling, men uni manbalar bilan solishtiraman. /chat — yordamchi, /help — barcha buyruqlar, /forget — rozilikni qaytarib olish.",
  },
  ru: {
    ask: "RuFact — проверка текста по источникам\n\nПеред началом примите политику конфиденциальности. Коротко: ваши тексты для проверки отправляются в Tavily и Google Gemini. Время проверок и чата в боте хранится вместе с вашим Telegram ID, именем и @username, и его видит владелец сайта.\n\nПолный текст: {url}\n\nНажмите кнопку внизу или отправьте /agree. До этого бот тексты не проверяет.",
    button: "✅ Принимаю политику конфиденциальности",
    done: "✅ Спасибо, бот готов\n\nПришлите текст или перешлите сообщение, и я сравню его с источниками. /chat — помощник, /help — все команды, /forget — отозвать согласие.",
  },
  en: {
    ask: "RuFact — check text against sources\n\nBefore you start, please agree to the privacy policy. In short: the texts you check go to Tavily and Google Gemini. The times of your checks and chats in the bot are kept with your Telegram ID, name and @username, and the site’s owner can see them.\n\nFull text: {url}\n\nPress the button below or send /agree. Until then the bot checks no texts.",
    button: "✅ I agree to the privacy policy",
    done: "✅ Thank you, the bot is ready\n\nSend a text or forward a message, and I’ll compare it with sources. /chat — helper, /help — all commands, /forget — take the agreement back.",
  },
};

export const telegramSupportCopy = {
  uz: {
    button: "❤️ RuFact’ni qo‘llab-quvvatlash",
    title: "❤️ RuFact’ni qo‘llab-quvvatlash",
    description: "RuFact bepul loyiha. Ixtiyoriy yordamingiz xizmat va axborotni tekshirishni rivojlantirishga yordam beradi. To‘lov majburiy emas va qo‘shimcha tekshiruv yoki aniqroq javob bermaydi.",
    choose: `Bir martalik Telegram Stars miqdorini tanlang: 5, 10 yoki 25 ⭐. Boshqa miqdor uchun /donate 15 kabi yozing (${STARS_MIN_AMOUNT}–${STARS_MAX_AMOUNT} butun Stars).`,
    disabled: "Telegram Stars orqali yordam hozircha yoqilmagan. Egasi talablar va ishga tayyorlikni tekshirgandan keyin uni yoqishi mumkin.",
    invalid: `${STARS_MIN_AMOUNT}–${STARS_MAX_AMOUNT} oralig‘ida butun Stars miqdorini kiriting, masalan: /donate 15.`,
    invoice: "Telegram’da bir martalik yordam hisobini ochish",
    pending: "Hali to‘lov tasdiqlanmadi. Faqat Telegram tasdiqlangan to‘lov xabarini yuborgandan keyin rahmat xabari keladi.",
    unavailable: "Hozir hisob yaratib bo‘lmadi. Keyinroq urinib ko‘ring. Bu xabar to‘lov amalga oshganini bildirmaydi.",
    paySupport: "🧾 To‘lov bo‘yicha yordam",
    contact: "To‘lov yoki qaytarish masalasi uchun loyiha egasi bilan bog‘laning. Telegram to‘lov kvitansiyasini saqlang; maxfiy ma’lumotni ochiq GitHub issue’ga joylamang.",
    contactLink: "Loyiha egasiga murojaat qilish",
    noContact: "To‘lov yordami hali sozlanmagan, shuning uchun yangi to‘lovlar qabul qilinmaydi. Telegram’dagi kvitansiyani saqlang va RuFact saytining fikr bildirish bo‘limidan egasiga murojaat qiling; ochiq xabarda to‘lov identifikatorlarini ko‘rsatmang.",
    terms: "📄 Ixtiyoriy yordam shartlari",
    termsBody: "Bu bir martalik ixtiyoriy yordam, obuna yoki pullik xizmat emas. Tekshirish bepul qoladi; yordam javob aniqligiga yoki limitlarga ta’sir qilmaydi. Faqat Telegram va hududingizdagi to‘lov, yosh va boshqa talablariga mos bo‘lsangiz to‘lang. Telegram Stars TON yoki kriptovalyuta emas. Xatolik yoki qaytarish masalasi: /paysupport.",
    retention: "To‘lov ma’lumotlari tekshirish va qaytarish uchun alohida saqlanadi: ixtiyoriy yordam 90 kun, saytdagi tarif 400 kun. /forget sozlamalar va AI kontekstini o‘chiradi, lekin tasdiqlangan to‘lov yozuvlarini o‘chirmaydi. Telegram o‘z qoidalariga ko‘ra kvitansiyalarni saqlaydi.",
  },
  ru: {
    button: "❤️ Поддержать RuFact",
    title: "❤️ Поддержать RuFact",
    description: "RuFact — бесплатный проект. Добровольная поддержка помогает поддерживать сервис и развивать проверку информации. Платить необязательно: поддержка не даёт дополнительных проверок или более точных ответов.",
    choose: `Выберите разовую поддержку: 5, 10 или 25 ⭐ Telegram Stars. Для своей суммы напишите, например, /donate 15 (целое число от ${STARS_MIN_AMOUNT} до ${STARS_MAX_AMOUNT}).`,
    disabled: "Поддержка через Telegram Stars пока выключена. Владелец сможет включить её после проверки требований и готовности проекта.",
    invalid: `Введите целое число Stars от ${STARS_MIN_AMOUNT} до ${STARS_MAX_AMOUNT}, например: /donate 15.`,
    invoice: "Открыть разовый счёт поддержки в Telegram",
    pending: "Оплата ещё не подтверждена. Благодарность придёт только после подтверждённого Telegram события оплаты.",
    unavailable: "Сейчас не удалось создать счёт. Попробуйте позже. Это сообщение не подтверждает оплату.",
    paySupport: "🧾 Помощь с оплатой",
    contact: "По вопросам оплаты или возврата обратитесь к владельцу проекта. Сохраните квитанцию Telegram; не публикуйте личные данные в открытом GitHub issue.",
    contactLink: "Связаться с владельцем проекта",
    noContact: "Поддержка по оплате ещё не настроена, поэтому новые платежи не принимаются. Сохраните квитанцию Telegram и обратитесь к владельцу через обратную связь на сайте RuFact; не публикуйте платёжные идентификаторы в открытом сообщении.",
    terms: "📄 Условия добровольной поддержки",
    termsBody: "Это разовая добровольная поддержка, а не подписка или платная услуга. Проверка остаётся бесплатной; поддержка не влияет на точность ответов и лимиты. Платите только при соблюдении требований Telegram, возрастных и региональных правил. Telegram Stars — не TON и не криптовалюта. Ошибка или возврат: /paysupport.",
    retention: "Данные об оплате хранятся отдельно для сверки и возврата: добровольная поддержка 90 дней, тариф на сайте 400 дней. /forget удаляет настройки и AI-контекст, но не подтверждённые платёжные записи. Telegram хранит квитанции по своим правилам.",
  },
  en: {
    button: "❤️ Support RuFact",
    title: "❤️ Support RuFact",
    description: "RuFact is a free project. Voluntary support helps maintain the service and improve information checking. Payment is never required and does not unlock more checks or more accurate answers.",
    choose: `Choose a one-off contribution: 5, 10 or 25 ⭐ Telegram Stars. For a custom amount, send e.g. /donate 15 (whole Stars from ${STARS_MIN_AMOUNT} to ${STARS_MAX_AMOUNT}).`,
    disabled: "Telegram Stars support is currently disabled. The owner can enable it after checking eligibility and production readiness.",
    invalid: `Enter a whole number of Stars from ${STARS_MIN_AMOUNT} to ${STARS_MAX_AMOUNT}, e.g. /donate 15.`,
    invoice: "Open the one-off support invoice in Telegram",
    pending: "Payment is not confirmed yet. A thank-you follows only after Telegram sends a confirmed payment event.",
    unavailable: "An invoice could not be created right now. Please try later. This message does not confirm a payment.",
    paySupport: "🧾 Payment support",
    contact: "Contact the project owner about a payment or refund. Keep your Telegram receipt; do not post personal information in a public GitHub issue.",
    contactLink: "Contact the project owner",
    noContact: "Payment support is not configured yet, so new payments are not accepted. Keep your Telegram receipt and contact the owner through feedback on the RuFact website; never post payment identifiers publicly.",
    terms: "📄 Voluntary support terms",
    termsBody: "This is one-off voluntary support, not a subscription or a paid service. Checking remains free; support does not change answer accuracy or limits. Pay only if you meet Telegram, age and regional requirements. Telegram Stars are not TON or cryptocurrency. Payment issues or refunds: /paysupport.",
    retention: "Payment records are stored separately for reconciliation and refunds: voluntary support for 90 days, a plan bought on the website for 400 days. /forget clears preferences and AI context, not confirmed payment records. Telegram retains receipts under its own policies.",
  },
};

export function escapeTelegramHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function telegramNotice(text: string) {
  const [heading, ...body] = text.split("\n");
  return `<b>${escapeTelegramHtml(heading)}</b>${body.length ? `\n${escapeTelegramHtml(body.join("\n"))}` : ""}`;
}

export function telegramButtonCommand(text: string) {
  const starsButton = /^(\d{1,5}) ⭐$/u.exec(text);
  // Old persistent keyboards (50/100/250) remain usable after the preset change.
  if (starsButton && isStarsAmount(Number(starsButton[1]))) return `/donate ${starsButton[1]}`;
  if (Object.values(telegramSupportCopy).some(copy => copy.button === text)) return "/donate";
  if (Object.values(telegramAgreementCopy).some(copy => copy.button === text)) return "/agree";
  const languages: Record<string, string> = { "🇺🇿 O‘zbekcha": "/uz", "🇷🇺 Русский": "/ru", "🇬🇧 English": "/en" };
  if (languages[text]) return languages[text];
  for (const copy of Object.values(telegramUi)) {
    if (text === copy.check) return "/check";
    if (text === copy.chat) return "/chat";
    if (text === copy.language) return "/language";
    if (text === copy.help) return "/help";
    if (text === copy.clear) return "/new";
    if (text === copy.stop) return "/stop";
  }
  return text;
}

export function telegramKeyboard(locale: AppLocale, webUrl: string, languages = false, chatMode = false, supportOptions = false, donations = false) {
  const copy = telegramUi[locale];
  const support = telegramSupportCopy[locale];
  return {
    keyboard: supportOptions ? [
      STARS_AMOUNTS.map(amount => ({ text: `${amount} ⭐` })),
      [{ text: chatMode ? copy.chat : copy.check }, { text: copy.language }],
      [{ text: support.button }, { text: copy.help }],
    ] : languages ? [[{ text: "🇺🇿 O‘zbekcha" }, { text: "🇷🇺 Русский" }, { text: "🇬🇧 English" }], [{ text: chatMode ? copy.chat : copy.check }, { text: copy.help }]] : chatMode ? [
      [{ text: copy.clear }, { text: copy.stop }],
      [{ text: copy.language }, { text: "↗ RuFact AI", web_app: { url: new URL("/chat", webUrl).href } }],
      [{ text: copy.check }, { text: copy.help }],
      ...(donations ? [[{ text: support.button }]] : []),
    ] : [
      [{ text: copy.check }, { text: copy.chat }],
      [{ text: copy.language }, { text: copy.help }],
      [{ text: "↗ RuFact", web_app: { url: webUrl } }],
      ...(donations ? [[{ text: support.button }]] : []),
    ],
    resize_keyboard: true,
    is_persistent: true,
    input_field_placeholder: chatMode ? copy.typing : locale === "ru" ? "Отправьте текст для проверки…" : locale === "en" ? "Send text to check…" : "Tekshirish uchun matn yuboring…",
  };
}

/** For somebody who has not agreed yet: the button for it, and what works without it. */
export function telegramAgreementKeyboard(locale: AppLocale, languages = false) {
  return {
    keyboard: [
      [{ text: telegramAgreementCopy[locale].button }],
      languages ? [{ text: "🇺🇿 O‘zbekcha" }, { text: "🇷🇺 Русский" }, { text: "🇬🇧 English" }] : [{ text: telegramUi[locale].language }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

export const telegramLoginCopy = {
  uz: { text: "Saytga kirish uchun quyidagi tugmani bosing. Telefon raqami va kod kerak emas.\n\nTelegram saytga ID raqamingiz, ismingiz, @username va rasmingiz havolasini beradi. Saytda maxfiylik siyosatiga rozi bo‘lgan bo‘lsangiz, u ID, ism va @username’ni saqlaydi va tashriflaringizni yozib boradi. Rasm havolasi saqlanmaydi.\n\nBu xabarni boshqalarga yubormang.", button: "RuFact saytiga kirish" },
  ru: { text: "Чтобы войти на сайт, нажмите кнопку ниже. Номер телефона и код не нужны.\n\nTelegram передаст сайту ваш ID, имя, @username и ссылку на фото. Если на сайте вы приняли политику конфиденциальности, он сохранит ID, имя и @username и начнёт записывать ваши посещения. Ссылка на фото не хранится.\n\nНе пересылайте это сообщение другим.", button: "Войти на сайт RuFact" },
  en: { text: "Press the button below to sign in to the website. No phone number or code is needed.\n\nTelegram gives the website your ID, name, @username and a link to your photo. If you agreed to the privacy policy on the website, it stores the ID, name and @username and starts a record of your visits. The photo link is not stored.\n\nDo not forward this message.", button: "Sign in to RuFact" },
};

const loginRequest = /^\/(?:login(?:@[A-Za-z0-9_]+)?|start(?:@[A-Za-z0-9_]+)?\s+login(?:_([A-Za-z0-9-]{16,40}))?)$/iu;

/** "/login", or the website's "t.me/<bot>?start=login_<one-time code>" link. */
export function isTelegramLoginRequest(text: string) {
  return loginRequest.test(text.trim());
}

/**
 * Telegram itself appends the signed account data to the URL, only for the person who presses the button. The website's
 * one-time code goes back with it, so that the browser that asked can finish without another click.
 */
export function telegramLoginKeyboard(locale: AppLocale, webUrl: string, request = "") {
  const url = new URL("/account", webUrl);
  const code = loginRequest.exec(request.trim())?.[1];
  if (code) url.searchParams.set("n", code);
  return { inline_keyboard: [[{ text: telegramLoginCopy[locale].button, login_url: { url: url.href } }]] };
}
