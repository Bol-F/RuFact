import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { ENTRY_DAYS, MAX_ACCOUNTS, MAX_ACTIONS, MAX_VISITS } from "#src/modules/activity/domain/activity.ts";

interface AccountsCopy {
  holidays: string; accounts: string; sections: string;
  intro: string; off: string; find: string; count: (accounts: number) => string; nobody: string; noMatch: string; unnamed: (id: number) => string;
  lastSeen: string; since: string; older: string; free: string; until: (plan: string, day: string) => string;
  gone: (deleted: string, erased: string) => string; returned: (deleted: string, erased: string) => string;
  erase: string; eraseQuestion: string; eraseYes: string;
  openings: string; openingsNote: string; notListed: string;
  all: string; missing: string; missingText: string;
  person: string; username: string; noUsername: string; plan: string; saving: string; savingOn: string; savingOff: string; notSaving: string;
  browsers: string; own: string; end: string; endFor: (device: string) => string; endAll: string; endAllQuestion: (name: string) => string; endAllYes: string; cancel: string;
  endedOne: string; endedAll: string; noBrowsers: string;
  activity: string; activityNote: string; visit: string; showAll: (entries: number) => string; none: string;
  checks: string; chats: string; noTexts: string; closed: (texts: number) => string; answer: string;
  cookies: string; cookiesText: string; signInCookie: string; visitsCookie: string; agreedCookie: string; adminCookie: string;
  stale: string; failed: string;
}

export const accountsCopy: Record<AppLocale, AccountsCopy> = {
  uz: {
    holidays: "Bayramlar", accounts: "Hisoblar", sections: "Panel bo‘limlari",
    intro: "Telegram orqali kirgan va maxfiylik siyosatiga rozi bo‘lganlar. Vaqt Toshkent bo‘yicha.",
    off: "Yozib borish to‘xtagan. Vercel’da PRIVACY_OPERATOR, PRIVACY_CONTACT va PRIVACY_DATABASE_COUNTRY sozlamalarini to‘ldiring.",
    find: "Ism, @username yoki ID", count: accounts => `${accounts} ta hisob, jami ${MAX_ACCOUNTS} taga joy bor.`, nobody: "Hali hech kim kirmagan.", noMatch: "Bunday hisob yo‘q.", unnamed: id => `Ismsiz, ID ${id}`,
    lastSeen: "Oxirgi marta", since: "Rozi bo‘lgan", older: "Yangi siyosatga hali rozi bo‘lmagan, yangi hech narsa yozilmaydi.", free: "Bepul tarif", until: (plan, day) => `${plan}, ${day} gacha`,
    gone: (deleted, erased) => `Hisobini o‘chirgan: ${deleted}. Yozuvlar yo‘qoladi: ${erased}.`,
    returned: (deleted, erased) => `Oldingi hisobini ${deleted} kuni o‘chirib, qaytib kelgan. Eski yozuvlar ${erased} kuni yo‘qoladi.`,
    erase: "Hozir yo‘q qilish", eraseQuestion: "O‘chirilgan hisobning yozuvlari yo‘q qilinsinmi? Ularni tiklab bo‘lmaydi.", eraseYes: "Ha, yo‘q qilinsin",
    openings: "Kimning yozuvlarini ochgansiz", openingsNote: "Ro‘yxat bir yil saqlanadi. Bu odamlarga maxfiylik siyosatida va’da qilingan.", notListed: "Ro‘yxatda yo‘q",
    all: "Barcha hisoblar", missing: "Hisob topilmadi", missingText: "Bu hisobning yozuvlari o‘chirilgan yoki havola noto‘g‘ri.",
    person: "Hisob", username: "Username", noUsername: "Yo‘q", plan: "Tarif", saving: "Matnlarni saqlash", savingOn: "Yoqilgan", savingOff: "Odam o‘chirib qo‘ygan", notSaving: "Saytda yoqilmagan",
    browsers: "Qurilmalar", own: "Bu sizning hisobingiz. Boshqa brauzerlarda hisob sahifasi orqali chiqasiz.", end: "Hisobdan chiqarish", endFor: device => `Hisobdan chiqarish: ${device}`,
    endAll: "Hamma joyda hisobdan chiqarish", endAllQuestion: name => `${name} barcha brauzerlarda hisobdan chiqarilsinmi? Qayta kirish uchun Telegram kerak bo‘ladi.`, endAllYes: "Ha, chiqarilsin", cancel: "Bekor qilish",
    endedOne: "O‘sha brauzerda hisobdan chiqarildi.", endedAll: "Barcha brauzerlarda hisobdan chiqarildi.", noBrowsers: "Hozir hech qaysi brauzerda ochiq emas.",
    activity: "Faollik", activityNote: `Oxirgi ${ENTRY_DAYS} kun, ko‘pi bilan ${MAX_VISITS} ta tashrif va ${MAX_ACTIONS} ta amal.`, visit: "Tashrif", showAll: entries => `Hammasini ko‘rsatish (${entries})`, none: "Hozircha yozuv yo‘q.",
    checks: "Tekshirilgan matnlar", chats: "AI chat suhbatlari", noTexts: "Saqlangan narsa yo‘q.", closed: texts => `Yana ${texts} ta eski yozuv ko‘rsatilmaydi: ular yangi siyosatdan oldin saqlangan.`, answer: "Javob",
    cookies: "Cookie fayllari", cookiesText: "Nomi va vazifasi. Qiymatlari saqlanmaydi: kirish cookie’sining qiymatini bilgan odam bu hisobga kira olardi.",
    signInCookie: "Hisobga kirganini eslab turadi.", visitsCookie: "Bu brauzerda tashriflar yozilishini bildiradi.", agreedCookie: "Maxfiylik siyosatiga rozi bo‘lganini eslab turadi.", adminCookie: "Shu panelni 12 soat ochiq tutadi.",
    stale: "Bu yozuv endi yo‘q. Sahifani yangilang.", failed: "Bajarilmadi. Internetni tekshirib, qayta urinib ko‘ring.",
  },
  ru: {
    holidays: "Праздники", accounts: "Аккаунты", sections: "Разделы панели",
    intro: "Люди, которые вошли через Telegram и приняли политику конфиденциальности. Время ташкентское.",
    off: "Запись остановлена. Заполните в Vercel настройки PRIVACY_OPERATOR, PRIVACY_CONTACT и PRIVACY_DATABASE_COUNTRY.",
    find: "Имя, @username или ID", count: accounts => `Аккаунтов: ${accounts}, всего поместится ${MAX_ACCOUNTS}.`, nobody: "Пока никто не вошёл.", noMatch: "Такого аккаунта нет.", unnamed: id => `Без имени, ID ${id}`,
    lastSeen: "Последний раз", since: "Согласие дано", older: "Новая политика ещё не принята, ничего нового не записывается.", free: "Бесплатный тариф", until: (plan, day) => `${plan} до ${day}`,
    gone: (deleted, erased) => `Аккаунт удалён ${deleted}. Записи исчезнут ${erased}.`,
    returned: (deleted, erased) => `Прежний аккаунт удалён ${deleted}, потом человек вернулся. Старые записи исчезнут ${erased}.`,
    erase: "Стереть сейчас", eraseQuestion: "Стереть записи удалённого аккаунта? Вернуть их будет нельзя.", eraseYes: "Да, стереть",
    openings: "Чьи записи вы открывали", openingsNote: "Список хранится год. Это обещано людям в политике конфиденциальности.", notListed: "Больше нет в списке",
    all: "Все аккаунты", missing: "Аккаунт не найден", missingText: "Записи этого аккаунта стёрты, или ссылка неверна.",
    person: "Аккаунт", username: "Username", noUsername: "Нет", plan: "Тариф", saving: "Сохранение текстов", savingOn: "Включено", savingOff: "Человек выключил", notSaving: "На сайте не включено",
    browsers: "Устройства", own: "Это ваш аккаунт. В других браузерах можно выйти на странице аккаунта.", end: "Завершить сеанс", endFor: device => `Завершить сеанс: ${device}`,
    endAll: "Завершить все сеансы", endAllQuestion: name => `Завершить все сеансы: ${name}? Чтобы войти снова, понадобится Telegram.`, endAllYes: "Да, завершить", cancel: "Отмена",
    endedOne: "Сеанс в том браузере завершён.", endedAll: "Все сеансы завершены.", noBrowsers: "Сейчас не открыт ни в одном браузере.",
    activity: "Активность", activityNote: `Последние ${ENTRY_DAYS} дней, не больше ${MAX_VISITS} посещений и ${MAX_ACTIONS} действий.`, visit: "Посещение", showAll: entries => `Показать всё (${entries})`, none: "Пока записей нет.",
    checks: "Проверенные тексты", chats: "Разговоры в AI-чате", noTexts: "Ничего не сохранено.", closed: texts => `Не показано старых записей: ${texts}. Они сохранены до новой политики.`, answer: "Ответ",
    cookies: "Файлы cookie", cookiesText: "Имя и назначение. Значения не хранятся: зная значение cookie для входа, можно было бы войти в этот аккаунт.",
    signInCookie: "Помнит, что человек вошёл.", visitsCookie: "Отмечает, что в этом браузере записываются посещения.", agreedCookie: "Помнит, что политика конфиденциальности принята.", adminCookie: "Держит эту панель открытой 12 часов.",
    stale: "Этой записи больше нет. Обновите страницу.", failed: "Не получилось. Проверьте интернет и попробуйте снова.",
  },
  en: {
    holidays: "Holidays", accounts: "Accounts", sections: "Panel sections",
    intro: "People who signed in with Telegram and agreed to the privacy policy. Times are Tashkent time.",
    off: "Recording has stopped. Fill in the settings PRIVACY_OPERATOR, PRIVACY_CONTACT and PRIVACY_DATABASE_COUNTRY in Vercel.",
    find: "Name, @username or ID", count: accounts => `Accounts: ${accounts}, with room for ${MAX_ACCOUNTS}.`, nobody: "Nobody has signed in yet.", noMatch: "There is no such account.", unnamed: id => `No name, ID ${id}`,
    lastSeen: "Last seen", since: "Agreed", older: "Hasn’t agreed to the new policy yet, so nothing new is recorded.", free: "Free plan", until: (plan, day) => `${plan} until ${day}`,
    gone: (deleted, erased) => `Account deleted on ${deleted}. Records are erased on ${erased}.`,
    returned: (deleted, erased) => `Deleted an earlier account on ${deleted} and came back. The old records are erased on ${erased}.`,
    erase: "Erase now", eraseQuestion: "Erase the records of the deleted account? They can’t be brought back.", eraseYes: "Yes, erase",
    openings: "Whose records you opened", openingsNote: "This list is kept for a year. The privacy policy promises it to people.", notListed: "No longer in the list",
    all: "All accounts", missing: "Account not found", missingText: "This account’s records are erased, or the link is wrong.",
    person: "Account", username: "Username", noUsername: "None", plan: "Plan", saving: "Saving texts", savingOn: "On", savingOff: "Switched off by the person", notSaving: "Not switched on for the site",
    browsers: "Devices", own: "This is your own account. You can sign out other browsers on the account page.", end: "End sign-in", endFor: device => `End sign-in: ${device}`,
    endAll: "End every sign-in", endAllQuestion: name => `Sign ${name} out in every browser? Signing in again takes Telegram.`, endAllYes: "Yes, sign out", cancel: "Cancel",
    endedOne: "That browser is signed out.", endedAll: "Every browser is signed out.", noBrowsers: "Not open in any browser right now.",
    activity: "Activity", activityNote: `The last ${ENTRY_DAYS} days, up to ${MAX_VISITS} visits and ${MAX_ACTIONS} actions.`, visit: "Visit", showAll: entries => `Show all (${entries})`, none: "Nothing recorded yet.",
    checks: "Checked texts", chats: "AI chats", noTexts: "Nothing is saved.", closed: texts => `Older items not shown: ${texts}. They were saved before the new policy.`, answer: "Answer",
    cookies: "Cookies", cookiesText: "Name and purpose. The values are not stored: whoever knew the value of the sign-in cookie could enter this account.",
    signInCookie: "Remembers that the person signed in.", visitsCookie: "Marks that visits are recorded in this browser.", agreedCookie: "Remembers the agreement to the privacy policy.", adminCookie: "Keeps this panel open for 12 hours.",
    stale: "That record is no longer there. Reload the page.", failed: "That didn’t work. Check your connection and try again.",
  },
};
