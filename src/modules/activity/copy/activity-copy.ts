import type { AppLocale } from "../../../../lib/i18n.ts";
import { ACCOUNT_DAYS, ENTRY_DAYS, type ActionKind, type VisitedPage } from "../domain/activity.ts";
import type { DeviceKind } from "../domain/device.ts";

/** Words for what was recorded. The person's own page and the panel use the same ones. */
interface RecordWords {
  kinds: Record<DeviceKind, string>;
  pages: Record<VisitedPage, string>;
  actions: Record<ActionKind, string>;
  unknownPlace: string;
}

export const recordWords: Record<AppLocale, RecordWords> = {
  uz: {
    kinds: { computer: "Kompyuter", phone: "Telefon", tablet: "Planshet" },
    pages: { "/": "Bosh sahifa", "/account": "Hisob", "/api-docs": "API", "/chat": "AI chat", "/model": "Qanday ishlaydi", "/plans": "Tariflar", "/privacy": "Ma’lumotlaringiz", "/profile": "Sozlamalar", "/support": "Qo‘llab-quvvatlash", other: "Boshqa sahifa" },
    actions: { "sign-in": "Kirish", "sign-out": "Chiqish", check: "Matn tekshirildi", chat: "AI chatga xabar", upload: "Fayl yuklandi", plan: "Tarif olindi", "history-on": "Tarix yoqildi", "history-off": "Tarix o‘chirildi", "bot-check": "Botda matn tekshirildi", "bot-chat": "Botda chatga xabar" },
    unknownPlace: "Joy noma’lum",
  },
  ru: {
    kinds: { computer: "Компьютер", phone: "Телефон", tablet: "Планшет" },
    pages: { "/": "Главная", "/account": "Аккаунт", "/api-docs": "API", "/chat": "AI-чат", "/model": "Как это работает", "/plans": "Тарифы", "/privacy": "Ваши данные", "/profile": "Настройки", "/support": "Поддержка", other: "Другая страница" },
    actions: { "sign-in": "Вход", "sign-out": "Выход", check: "Проверка текста", chat: "Сообщение в AI-чате", upload: "Загрузка файла", plan: "Покупка тарифа", "history-on": "История включена", "history-off": "История выключена", "bot-check": "Проверка текста в боте", "bot-chat": "Сообщение в чате бота" },
    unknownPlace: "Место неизвестно",
  },
  en: {
    kinds: { computer: "Computer", phone: "Phone", tablet: "Tablet" },
    pages: { "/": "Main page", "/account": "Account", "/api-docs": "API", "/chat": "AI chat", "/model": "How it works", "/plans": "Plans", "/privacy": "Your data", "/profile": "Settings", "/support": "Support", other: "Another page" },
    actions: { "sign-in": "Signed in", "sign-out": "Signed out", check: "Checked a text", chat: "Wrote in the AI chat", upload: "Uploaded a file", plan: "Bought a plan", "history-on": "Switched history on", "history-off": "Switched history off", "bot-check": "Checked a text in the bot", "bot-chat": "Wrote in the bot’s chat" },
    unknownPlace: "Place unknown",
  },
};

export interface Keeper { operator: string; country: Record<AppLocale, string> }

interface ActivityCopy {
  title: string;
  question: string; what: string; why: string; who: (keeper: Keeper) => string; howLong: string; free: string;
  otherBrowser: string; wholeAccount: string; newNotice: string;
  agree: string; refuse: string; refused: string; askAgain: string; more: string;
  on: (since: string) => string; stopped: string; stop: string; removed: string;
  browsers: string; browsersNote: string; thisBrowser: string; signedIn: string; lastVisit: string; noVisitYet: string; end: string; endFor: (device: string) => string;
  visits: string; actions: string; none: string; shortened: string; showFull: string;
  security: string; securityText: string; endOthers: string; endedOthers: string; endedOne: string;
  confirmTitle: string; confirmText: string; confirmed: string; otherAccount: (name: string, id: number) => string;
  deleteTitle: string; deleteText: string; deleteButton: string; deleteQuestion: string; deleteYes: string; cancel: string;
  errors: Record<"notice" | "full" | "busy" | "missing" | "out" | "other", string>;
}

const MONTHS = Math.round(ACCOUNT_DAYS / 30.4);

export const activityCopy: Record<AppLocale, ActivityCopy> = {
  uz: {
    title: "Tashriflar va qurilmalar",
    question: "Tashriflaringiz yozib borilsinmi?",
    what: "Rozi bo‘lsangiz, RuFact har bir tashrifni yozib boradi: qachon kirganingiz, IP manzilingiz, taxminiy mamlakat va shahar, brauzer, tizim, qurilma, til va birinchi ochilgan sahifa. Saytda va botda nima qilganingizning vaqti ham yoziladi: kirish va chiqish, tekshiruv, chat, fayl yuklash, tarif olish, tarixni yoqish va o‘chirish. Telegram ID raqamingiz, ismingiz va @username ham saqlanadi. Matnlarning o‘zi hech qachon yozilmaydi.",
    why: "Bu sayt egasiga RuFact’dan qanday foydalanilayotganini ko‘rish va muammo chiqqanda yordam berish uchun kerak. Xuddi shu ro‘yxatni siz ham shu yerda ko‘rasiz.",
    who: ({ operator, country }) => `Yozuvlarni faqat siz va sayt egasi (${operator}) ko‘radi. Ismingiz, manzil va qurilmalar serverda shifrlangan holda saqlanadi (davlat: ${country.uz}).`,
    howLong: `Tashriflar va amallar ${ENTRY_DAYS} kundan keyin, ismingiz va brauzerlar ro‘yxati oxirgi tashrifdan ${MONTHS} oy o‘tgach o‘chadi. Istalgan payt to‘xtatishingiz mumkin, shunda hammasi darhol o‘chiriladi.`,
    free: "Rozi bo‘lmasangiz ham, sayt xuddi shunday ishlayveradi.",
    otherBrowser: "Hisobingizda yozib borish yoqilgan, lekin bu brauzerda emas. Bu yerdagi tashriflar ham yozilsinmi?",
    wholeAccount: "Kirishlar va amallar vaqti har qanday javobda ham butun hisob bo‘yicha yoziladi. Ularni ham to‘xtatish uchun “To‘xtatish va yozuvlarni o‘chirish” tugmasini bosing.",
    newNotice: "Shartlar o‘zgardi, shuning uchun yozib borish to‘xtatildi. Yangi matnni o‘qing va qaytadan tanlang. Oldingi yozuvlar quyida.",
    agree: "Yozilishiga roziman", refuse: "Yozilmasin", refused: "Bu brauzerdagi tashriflar yozilmaydi.", askAgain: "Javobni o‘zgartirish", more: "Ma’lumotlaringiz haqida batafsil",
    on: since => `Yozib borish ${since} dan beri yoqilgan.`, stopped: "Yozib borish hozir to‘xtatilgan. Saqlangan yozuvlar quyida.", stop: "To‘xtatish va yozuvlarni o‘chirish", removed: "Yozib borish to‘xtatildi, barcha yozuvlar o‘chirildi.",
    browsers: "Brauzerlar", browsersNote: "Rozilik berganingizdan keyin ko‘ringan brauzerlar. Undan oldingi kirishlar bu ro‘yxatda bo‘lmasligi mumkin, tashriflar esa faqat yozib borishga ruxsat bergan brauzerlaringizda ko‘rinadi. Shubhangiz bo‘lsa, boshqa hamma joyda hisobdan chiqing.", thisBrowser: "Shu brauzer", signedIn: "Kirilgan:", lastVisit: "Oxirgi tashrif:", noVisitYet: "Tashrif yozilmagan", end: "Hisobdan chiqarish", endFor: device => `Hisobdan chiqarish: ${device}`,
    visits: "Oxirgi 30 kundagi tashriflar", actions: "Oxirgi 30 kundagi amallar", none: "Hozircha yozuv yo‘q.", shortened: "IP manzillar qisqartirilgan.", showFull: "To‘liq ko‘rsatish",
    security: "Xavfsizlik", securityText: "Begona odam hisobingizga kirgan deb o‘ylasangiz yoki umumiy qurilmadan chiqishni unutgan bo‘lsangiz, boshqa barcha brauzerlarda hisobdan chiqing.", endOthers: "Boshqa hamma joyda chiqish", endedOthers: "Boshqa barcha brauzerlarda hisobdan chiqildi.", endedOne: "O‘sha brauzerda hisobdan chiqildi.",
    confirmTitle: "Avval Telegram orqali tasdiqlang", confirmText: "Bu haqiqatan ham siz ekaningizni tasdiqlang. Shundan keyin 10 daqiqa davomida boshqa brauzerlarda hisobdan chiqishingiz, hisobni o‘chirishingiz va IP manzillarni to‘liq ko‘rishingiz mumkin.", confirmed: "Tasdiqlandi. 10 daqiqa davomida bu amallarning hammasi ochiq.",
    otherAccount: (name, id) => `Siz boshqa Telegram hisobidan (${name}) tasdiqladingiz. Telegram’da ID raqami ${id} bo‘lgan hisobga o‘ting va qaytadan tasdiqlang.`,
    deleteTitle: "Hisobni o‘chirish", deleteText: "Tarix, rasm, tashriflar yozuvi va botdagi sozlamalar o‘chiriladi, hamma joyda hisobdan chiqiladi. Amaldagi tarif to‘xtamaydi: qayta kirsangiz, u joyida bo‘ladi. To‘lovlar yozuvi belgilangan muddat davomida saqlanadi.", deleteButton: "Hisobni o‘chirish", deleteQuestion: "Hisob o‘chirilsinmi? Uni qaytarib bo‘lmaydi.", deleteYes: "Ha, o‘chirilsin", cancel: "Bekor qilish",
    errors: { notice: "Matn yangilangan. Sahifani yangilang va qaytadan o‘qib chiqing.", full: "Hozir yangi yozuvlar uchun joy yo‘q. Hech narsa saqlanmadi.", busy: "Bugungi so‘rovlar tugadi. Toshkent vaqti bilan 05:00 dan keyin qayta urinib ko‘ring.", missing: "O‘sha brauzerda allaqachon hisobdan chiqilgan. Sahifani yangilang.", out: "Siz hisobdan chiqqansiz. Sahifani yangilab, qayta kiring.", other: "Amal bajarilmadi. Birozdan keyin qayta urinib ko‘ring." },
  },
  ru: {
    title: "Посещения и устройства",
    question: "Записывать ваши посещения?",
    what: "Если вы согласитесь, RuFact будет записывать каждое посещение: когда вы зашли, ваш IP-адрес, примерные страну и город, браузер, систему, устройство, язык и первую открытую страницу. Записывается и время действий на сайте и в боте: вход и выход, проверка, чат, загрузка файла, покупка тарифа, включение и выключение истории. Сохраняются также ваш Telegram ID, имя и @username. Сами тексты не записываются никогда.",
    why: "Это нужно владельцу сайта, чтобы видеть, как пользуются RuFact, и помогать, если что-то не работает. Вы видите здесь тот же список.",
    who: ({ operator, country }) => `Записи видите только вы и владелец сайта (${operator}). Имя, адреса и устройства хранятся на сервере в зашифрованном виде (страна: ${country.ru}).`,
    howLong: `Посещения и действия удаляются через ${ENTRY_DAYS} дней, имя и список браузеров — через ${MONTHS} месяцев после последнего посещения. Остановить запись можно в любой момент, тогда всё удаляется сразу.`,
    free: "Если вы откажетесь, сайт будет работать точно так же.",
    otherBrowser: "Запись включена для вашего аккаунта, но не в этом браузере. Записывать посещения и здесь?",
    wholeAccount: "Входы и время действий записываются для всего аккаунта при любом ответе. Чтобы остановить и это, нажмите «Остановить и удалить записи».",
    newNotice: "Условия изменились, поэтому запись остановлена. Прочитайте новый текст и выберите заново. Прежние записи ниже.",
    agree: "Разрешить запись", refuse: "Не записывать", refused: "Посещения в этом браузере не записываются.", askAgain: "Изменить ответ", more: "Подробно о ваших данных",
    on: since => `Запись включена с ${since.replace(/\.$/u, "")}.`, stopped: "Запись сейчас остановлена. Сохранённые записи ниже.", stop: "Остановить и удалить записи", removed: "Запись остановлена, все записи удалены.",
    browsers: "Браузеры", browsersNote: "Браузеры, которые появились после вашего согласия. Более ранних входов в списке может не быть, а посещения видны только там, где вы разрешили их записывать. Если сомневаетесь, выйдите везде, кроме этого браузера.", thisBrowser: "Этот браузер", signedIn: "Вход:", lastVisit: "Последнее посещение:", noVisitYet: "Посещения не записаны", end: "Выйти там", endFor: device => `Выйти там: ${device}`,
    visits: "Посещения за последние 30 дней", actions: "Действия за последние 30 дней", none: "Пока записей нет.", shortened: "IP-адреса показаны не полностью.", showFull: "Показать целиком",
    security: "Безопасность", securityText: "Если вам кажется, что в аккаунт зашёл кто-то чужой, или вы забыли выйти на чужом устройстве, выйдите во всех остальных браузерах.", endOthers: "Выйти везде, кроме этого браузера", endedOthers: "Во всех остальных браузерах выполнен выход.", endedOne: "В том браузере выполнен выход.",
    confirmTitle: "Сначала подтвердите вход через Telegram", confirmText: "Подтвердите, что это действительно вы. После этого в течение 10 минут можно выйти в других браузерах, удалить аккаунт и увидеть IP-адреса целиком.", confirmed: "Подтверждено. В течение 10 минут всё это доступно.",
    otherAccount: (name, id) => `Вы подтвердили вход из другого аккаунта Telegram (${name}). Переключитесь в Telegram на аккаунт с ID ${id} и подтвердите ещё раз.`,
    deleteTitle: "Удаление аккаунта", deleteText: "Будут удалены история, аватар, записи посещений и настройки в боте, и вы выйдете из аккаунта во всех браузерах. Действующий тариф останется: если войти снова, он будет на месте. Записи об оплате хранятся до конца своего срока.", deleteButton: "Удалить аккаунт", deleteQuestion: "Удалить аккаунт? Вернуть его будет нельзя.", deleteYes: "Да, удалить", cancel: "Отмена",
    errors: { notice: "Текст обновился. Обновите страницу и прочитайте его ещё раз.", full: "Сейчас нет места для новых записей. Ничего не сохранено.", busy: "На сегодня запросы закончились. Попробуйте после 05:00 по Ташкенту.", missing: "В том браузере уже выполнен выход. Обновите страницу.", out: "Вы вышли из аккаунта. Обновите страницу и войдите снова.", other: "Не получилось. Попробуйте ещё раз чуть позже." },
  },
  en: {
    title: "Visits and devices",
    question: "Keep a record of your visits?",
    what: "If you agree, RuFact writes down each visit: when you came, your IP address, the approximate country and city, your browser, system, device and language, and the first page you opened. It also writes down when you did something on the site or in the bot: signed in or out, checked a text, chatted, uploaded a file, bought a plan, or switched your history on or off. Your Telegram ID, first name and @username are stored too. The texts themselves are never recorded.",
    why: "The site’s owner needs this to see how RuFact is used and to help when something goes wrong. You see the same list here.",
    who: ({ operator, country }) => `Only you and the site’s owner (${operator}) can see the records. Your name, addresses and devices are stored encrypted on a server (country: ${country.en}).`,
    howLong: `Visits and actions are deleted after ${ENTRY_DAYS} days, your name and the list of browsers ${MONTHS} months after your last visit. You can stop at any time, and everything is then deleted at once.`,
    free: "The site works the same if you say no.",
    otherBrowser: "Recording is on for your account, but not in this browser. Record visits here too?",
    wholeAccount: "Sign-ins and the times of your actions are recorded for the whole account, whatever you answer. To stop that too, press “Stop and delete the records”.",
    newNotice: "The terms have changed, so recording has stopped. Read the new text and choose again. Your earlier records are below.",
    agree: "Allow recording", refuse: "Don’t record", refused: "Visits in this browser are not recorded.", askAgain: "Change my answer", more: "More about your data",
    on: since => `Recording has been on since ${since}.`, stopped: "Recording is stopped at the moment. What was stored is below.", stop: "Stop and delete the records", removed: "Recording has stopped and every record is deleted.",
    browsers: "Browsers", browsersNote: "Browsers seen since you agreed. Earlier sign-ins may be missing from this list, and visits show only where you allowed them to be recorded. If in doubt, sign out everywhere else.", thisBrowser: "This browser", signedIn: "Signed in:", lastVisit: "Last visit:", noVisitYet: "No visit recorded", end: "Sign out there", endFor: device => `Sign out there: ${device}`,
    visits: "Visits in the last 30 days", actions: "Actions in the last 30 days", none: "Nothing recorded yet.", shortened: "IP addresses are shortened.", showFull: "Show in full",
    security: "Security", securityText: "If you think a stranger is in your account, or you forgot to sign out on a shared device, sign out in every other browser.", endOthers: "Sign out everywhere else", endedOthers: "Every other browser is signed out.", endedOne: "That browser is signed out.",
    confirmTitle: "Confirm with Telegram first", confirmText: "Confirm that it is really you. For 10 minutes after that you can sign out other browsers, delete the account and see IP addresses in full.", confirmed: "Confirmed. For 10 minutes you can do all of this.",
    otherAccount: (name, id) => `You confirmed from another Telegram account (${name}). In Telegram, switch to the account with the ID ${id} and confirm again.`,
    deleteTitle: "Delete your account", deleteText: "This deletes your history, picture, visit records and bot settings, and signs you out everywhere. An active plan stays: if you sign in again, it is still there. Payment records are kept until their time is up.", deleteButton: "Delete account", deleteQuestion: "Delete your account? It can’t be brought back.", deleteYes: "Yes, delete", cancel: "Cancel",
    errors: { notice: "The text has changed. Reload the page and read it again.", full: "There is no room for new records at the moment. Nothing was stored.", busy: "No more requests today. Try again after 05:00 Tashkent time.", missing: "That browser is already signed out. Reload the page.", out: "You have signed out. Reload the page and sign in again.", other: "That didn’t work. Try again in a little while." },
  },
};
