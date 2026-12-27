import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { ENTRY_DAYS, type ActionKind, type VisitedPage } from "../domain/activity.ts";
import type { DeviceKind } from "../domain/device.ts";

/** Words for what was recorded. Only the panel shows it. */
interface RecordWords {
  kinds: Record<DeviceKind, string>;
  pages: Record<VisitedPage, string>;
  actions: Record<ActionKind, string>;
  unknownPlace: string;
}

export const recordWords: Record<AppLocale, RecordWords> = {
  uz: {
    kinds: { computer: "Kompyuter", phone: "Telefon", tablet: "Planshet" },
    pages: { "/": "Bosh sahifa", "/account": "Hisob", "/api-docs": "API", "/chat": "AI chat", "/model": "Qanday ishlaydi", "/plans": "Tariflar", "/privacy": "Maxfiylik siyosati", "/profile": "Sozlamalar", "/support": "Qo‘llab-quvvatlash", other: "Boshqa sahifa" },
    actions: { "sign-in": "Kirish", "sign-out": "Chiqish", check: "Matn tekshirildi", chat: "AI chatga xabar", upload: "Fayl yuklandi", plan: "Tarif olindi", "history-on": "Matnlarni saqlash yoqildi", "history-off": "Matnlarni saqlash o‘chirildi", "bot-check": "Botda matn tekshirildi", "bot-chat": "Botda chatga xabar" },
    unknownPlace: "Joy noma’lum",
  },
  ru: {
    kinds: { computer: "Компьютер", phone: "Телефон", tablet: "Планшет" },
    pages: { "/": "Главная", "/account": "Аккаунт", "/api-docs": "API", "/chat": "AI-чат", "/model": "Как это работает", "/plans": "Тарифы", "/privacy": "Политика конфиденциальности", "/profile": "Настройки", "/support": "Поддержка", other: "Другая страница" },
    actions: { "sign-in": "Вход", "sign-out": "Выход", check: "Проверка текста", chat: "Сообщение в AI-чате", upload: "Загрузка файла", plan: "Покупка тарифа", "history-on": "Включено сохранение текстов", "history-off": "Выключено сохранение текстов", "bot-check": "Проверка текста в боте", "bot-chat": "Сообщение в чате бота" },
    unknownPlace: "Место неизвестно",
  },
  en: {
    kinds: { computer: "Computer", phone: "Phone", tablet: "Tablet" },
    pages: { "/": "Main page", "/account": "Account", "/api-docs": "API", "/chat": "AI chat", "/model": "How it works", "/plans": "Plans", "/privacy": "Privacy policy", "/profile": "Settings", "/support": "Support", other: "Another page" },
    actions: { "sign-in": "Signed in", "sign-out": "Signed out", check: "Checked a text", chat: "Wrote in the AI chat", upload: "Uploaded a file", plan: "Bought a plan", "history-on": "Saving texts switched on", "history-off": "Saving texts switched off", "bot-check": "Checked a text in the bot", "bot-chat": "Wrote in the bot’s chat" },
    unknownPlace: "Place unknown",
  },
};

interface ActivityCopy {
  title: string; more: string;
  on: (since: string) => string; ask: string; newNotice: string; noRoom: string; stopped: string; erased: (day: string) => string; stop: string; removed: string;
  security: string; securityText: string; endOthers: string; endedOthers: string;
  confirmTitle: string; confirmText: string; confirmed: string; otherAccount: (name: string, id: number) => string;
  deleteTitle: string; deleteText: string; deleteAtOnce: string; deleteRest: (day: string) => string; deleteButton: string; deleteQuestion: string; deleteYes: string; cancel: string;
  errors: Record<"busy" | "out" | "other", string>;
}

export const activityCopy: Record<AppLocale, ActivityCopy> = {
  uz: {
    title: "Maxfiylik", more: "Maxfiylik siyosati",
    on: since => `Siz ${since} kuni maxfiylik siyosatiga rozi bo‘lgansiz. Tashriflaringiz, IP manzilingiz, qurilmangiz va amallaringiz yozib boriladi, bu yozuvlarni faqat sayt egasi ko‘radi. Siz haqingizda nima yozilganini bilmoqchi bo‘lsangiz, unga yozing: manzil maxfiylik siyosatida bor.`,
    ask: "Bu hisob maxfiylik siyosatiga hali rozi bo‘lmagan, shuning uchun u haqida yangi hech narsa saqlanmaydi. Saqlanganlarini rozi bo‘lmasdan ham o‘chirishingiz mumkin.",
    newNotice: "Maxfiylik siyosati o‘zgardi, shuning uchun yangi hech narsa yozilmayapti. Yangi siyosatga rozi bo‘lishingiz yoki eski yozuvlarni darhol o‘chirishingiz mumkin.",
    noRoom: "Yangi hisoblar uchun joy tugagan, shuning uchun bu hisob haqida hech narsa yozilmayapti. Sayt odatdagidek ishlaydi.",
    stopped: "Yozib borish hozir to‘xtatilgan.", erased: day => `Bu Telegram ID bilan ochilgan oldingi hisob o‘chirilgan. Uning yozuvlari ${day} kuni butunlay o‘chadi.`,
    stop: "Eski yozuvlarni o‘chirish", removed: "Eski yozuvlar o‘chirildi.",
    security: "Xavfsizlik", securityText: "Begona odam hisobingizga kirgan deb o‘ylasangiz yoki umumiy qurilmadan chiqishni unutgan bo‘lsangiz, boshqa barcha brauzerlarda hisobdan chiqing.", endOthers: "Boshqa hamma joyda chiqish", endedOthers: "Boshqa barcha brauzerlarda hisobdan chiqildi.",
    confirmTitle: "Avval Telegram orqali tasdiqlang", confirmText: "Bu haqiqatan ham siz ekaningizni tasdiqlang. Shundan keyin 10 daqiqa davomida boshqa brauzerlarda hisobdan chiqishingiz va hisobni o‘chirishingiz mumkin.", confirmed: "Tasdiqlandi. 10 daqiqa davomida bu amallarning hammasi ochiq.",
    otherAccount: (name, id) => `Siz boshqa Telegram hisobidan (${name}) tasdiqladingiz. Telegram’da ID raqami ${id} bo‘lgan hisobga o‘ting va qaytadan tasdiqlang.`,
    deleteTitle: "Hisobni o‘chirish", deleteText: `Saqlangan matn va suhbatlar, hisob rasmi va botdagi sozlamalar darhol o‘chiriladi, hamma joyda hisobdan chiqiladi. Telegram ID, ismingiz, @username, tashriflar, IP manzillar va qurilmalar yana ${ENTRY_DAYS} kun turadi, bu vaqtda ularni sayt egasi ko‘ra oladi, keyin ular butunlay o‘chadi. Amaldagi tarif to‘xtamaydi: qayta kirsangiz, u joyida bo‘ladi. To‘lovlar yozuvi belgilangan muddat davomida saqlanadi.`, deleteAtOnce: "Matnlar, hisob rasmi, tashriflar yozuvi va botdagi sozlamalar darhol o‘chiriladi, hamma joyda hisobdan chiqiladi. Amaldagi tarif to‘xtamaydi: qayta kirsangiz, u joyida bo‘ladi. To‘lovlar yozuvi belgilangan muddat davomida saqlanadi.", deleteRest: day => `Matnlar, hisob rasmi va botdagi sozlamalar darhol o‘chiriladi, hamma joyda hisobdan chiqiladi. Oldingi hisobingiz yozuvlari (ism, tashriflar, IP manzillar va qurilmalar) ${day} kunigacha qoladi, keyin butunlay o‘chadi. Amaldagi tarif to‘xtamaydi: qayta kirsangiz, u joyida bo‘ladi. To‘lovlar yozuvi belgilangan muddat davomida saqlanadi.`, deleteButton: "Hisobni o‘chirish", deleteQuestion: "Hisob o‘chirilsinmi? Uni qaytarib bo‘lmaydi.", deleteYes: "Ha, o‘chirilsin", cancel: "Bekor qilish",
    errors: { busy: "Bugungi so‘rovlar tugadi. Toshkent vaqti bilan 05:00 dan keyin qayta urinib ko‘ring.", out: "Siz hisobdan chiqqansiz. Sahifani yangilab, qayta kiring.", other: "Amal bajarilmadi. Birozdan keyin qayta urinib ko‘ring." },
  },
  ru: {
    title: "Конфиденциальность", more: "Политика конфиденциальности",
    on: since => `Вы приняли политику конфиденциальности ${since}. Сайт записывает ваши посещения, IP-адрес, устройство и действия, и эти записи видит только владелец сайта. Чтобы узнать, что записано о вас, напишите владельцу: адрес есть в политике.`,
    ask: "Для этого аккаунта политика конфиденциальности ещё не принята, поэтому ничего нового о нём не хранится. Удалить сохранённое можно и без согласия.",
    newNotice: "Политика конфиденциальности изменилась, поэтому ничего нового не записывается. Вы можете принять новую политику или сразу удалить прежние записи.",
    noRoom: "Места для новых аккаунтов сейчас нет, поэтому об этом аккаунте ничего не записывается. Сайт работает как обычно.",
    stopped: "Запись сейчас остановлена.", erased: day => `Прежний аккаунт с этим Telegram ID удалён. Его записи будут стёрты окончательно ${day}.`,
    stop: "Удалить прежние записи", removed: "Прежние записи удалены.",
    security: "Безопасность", securityText: "Если вам кажется, что в аккаунт зашёл кто-то чужой, или вы забыли выйти на чужом устройстве, выйдите во всех остальных браузерах.", endOthers: "Выйти везде, кроме этого браузера", endedOthers: "Во всех остальных браузерах выполнен выход.",
    confirmTitle: "Сначала подтвердите вход через Telegram", confirmText: "Подтвердите, что это действительно вы. После этого в течение 10 минут можно выйти в других браузерах и удалить аккаунт.", confirmed: "Подтверждено. В течение 10 минут всё это доступно.",
    otherAccount: (name, id) => `Вы подтвердили вход из другого аккаунта Telegram (${name}). Переключитесь в Telegram на аккаунт с ID ${id} и подтвердите ещё раз.`,
    deleteTitle: "Удаление аккаунта", deleteText: `Сохранённые тексты и разговоры, аватар и настройки в боте удаляются сразу, и вы выходите из аккаунта во всех браузерах. Telegram ID, имя, @username, посещения, IP-адреса и устройства хранятся ещё ${ENTRY_DAYS} дней: всё это время их может видеть владелец сайта, потом они стираются окончательно. Действующий тариф останется: если войти снова, он будет на месте. Записи об оплате хранятся до конца своего срока.`, deleteAtOnce: "Тексты, аватар, записи посещений и настройки в боте удаляются сразу, и вы выходите из аккаунта во всех браузерах. Действующий тариф останется: если войти снова, он будет на месте. Записи об оплате хранятся до конца своего срока.", deleteRest: day => `Тексты, аватар и настройки в боте удаляются сразу, и вы выходите из аккаунта во всех браузерах. Записи прежнего аккаунта (имя, посещения, IP-адреса и устройства) хранятся до ${day}, потом стираются окончательно. Действующий тариф останется: если войти снова, он будет на месте. Записи об оплате хранятся до конца своего срока.`, deleteButton: "Удалить аккаунт", deleteQuestion: "Удалить аккаунт? Вернуть его будет нельзя.", deleteYes: "Да, удалить", cancel: "Отмена",
    errors: { busy: "На сегодня запросы закончились. Попробуйте после 05:00 по Ташкенту.", out: "Вы вышли из аккаунта. Обновите страницу и войдите снова.", other: "Не получилось. Попробуйте ещё раз чуть позже." },
  },
  en: {
    title: "Privacy", more: "Privacy policy",
    on: since => `You agreed to the privacy policy on ${since}. The site records your visits, IP address, device and actions, and only the site’s owner can see these records. To find out what is recorded about you, write to the owner. The address is in the policy.`,
    ask: "This account hasn’t agreed to the privacy policy yet, so nothing new is stored about it. You can delete what is stored without agreeing.",
    newNotice: "The privacy policy has changed, so nothing new is recorded. You can agree to the new policy, or delete the earlier records at once.",
    noRoom: "There is no room for more accounts, so nothing is recorded about this one. The site works as usual.",
    stopped: "Recording is stopped at the moment.", erased: day => `An earlier account with this Telegram ID was deleted. Its records are erased for good on ${day}.`,
    stop: "Delete the earlier records", removed: "The earlier records are deleted.",
    security: "Security", securityText: "If you think a stranger is in your account, or you forgot to sign out on a shared device, sign out in every other browser.", endOthers: "Sign out everywhere else", endedOthers: "Every other browser is signed out.",
    confirmTitle: "Confirm with Telegram first", confirmText: "Confirm that it is really you. For 10 minutes after that you can sign out other browsers and delete the account.", confirmed: "Confirmed. For 10 minutes you can do all of this.",
    otherAccount: (name, id) => `You confirmed from another Telegram account (${name}). In Telegram, switch to the account with the ID ${id} and confirm again.`,
    deleteTitle: "Delete your account", deleteText: `Saved texts and chats, your picture and your bot settings are deleted at once, and you are signed out everywhere. Your Telegram ID, name, @username, visits, IP addresses and devices stay for ${ENTRY_DAYS} more days. The site’s owner can see them during that time, and then they are erased for good. An active plan stays: if you sign in again, it is still there. Payment records are kept until their time is up.`, deleteAtOnce: "Texts, your picture, visit records and bot settings are deleted at once, and you are signed out everywhere. An active plan stays: if you sign in again, it is still there. Payment records are kept until their time is up.", deleteRest: day => `Texts, your picture and bot settings are deleted at once, and you are signed out everywhere. The records of your earlier account (name, visits, IP addresses and devices) stay until ${day} and are then erased for good. An active plan stays: if you sign in again, it is still there. Payment records are kept until their time is up.`, deleteButton: "Delete account", deleteQuestion: "Delete your account? It can’t be brought back.", deleteYes: "Yes, delete", cancel: "Cancel",
    errors: { busy: "No more requests today. Try again after 05:00 Tashkent time.", out: "You have signed out. Reload the page and sign in again.", other: "That didn’t work. Try again in a little while." },
  },
};
