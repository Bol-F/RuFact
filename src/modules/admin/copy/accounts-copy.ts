import type { AppLocale } from "../../../../lib/i18n.ts";
import { MAX_ACCOUNTS } from "#src/modules/activity/domain/activity.ts";

interface AccountsCopy {
  holidays: string; accounts: string; sections: string;
  intro: string; off: string; find: string; count: (accounts: number) => string; nobody: string; noMatch: string; unnamed: (id: number) => string;
  lastVisit: string; since: string; older: string; free: string; until: (plan: string, day: string) => string;
  openings: string; openingsNote: string; noOpenings: string; notListed: string;
  all: string; missing: string; missingText: string; person: string; personNote: string;
  username: string; noUsername: string; history: string; historyOn: string; historyOff: string; noHistory: string; plan: string;
  browsers: string; browsersNote: string; own: string; end: string; endFor: (device: string) => string; endAll: string; endAllQuestion: (name: string) => string; endAllYes: string; cancel: string;
  endedOne: string; endedAll: string; noBrowsers: string; hiddenBrowsers: string;
  visits: string; actions: string; none: string; lastOnly: (most: number) => string;
  cookies: string; cookiesText: string; signInCookie: string; visitsCookie: string; adminCookie: string;
  gone: string; failed: string;
}

export const accountsCopy: Record<AppLocale, AccountsCopy> = {
  uz: {
    holidays: "Bayramlar", accounts: "Hisoblar", sections: "Panel bo‘limlari",
    intro: "Telegram orqali kirgan va tashriflari yozilishiga rozi bo‘lgan odamlar. Boshqalar bu yerda ko‘rinmaydi. Vaqt Toshkent bo‘yicha.",
    off: "Yozib borish yoqilmagan, sayt hech kimdan rozilik so‘ramaydi. Vercel’da PRIVACY_OPERATOR, PRIVACY_CONTACT va PRIVACY_DATABASE_COUNTRY sozlamalarini to‘ldiring.",
    find: "Ism, @username yoki ID", count: accounts => `${accounts} ta hisob. Jami ${MAX_ACCOUNTS} ta hisobga joy bor.`, nobody: "Hali hech kim rozilik bermagan.", noMatch: "Bunday hisob yo‘q.", unnamed: id => `Ismsiz, ID ${id}`,
    lastVisit: "Oxirgi tashrif", since: "Rozilik bergan", older: "Eski shartlarga rozi bo‘lgan. Yangisiga rozi bo‘lguncha hech narsa yozilmaydi.", free: "Bepul tarif", until: (plan, day) => `${plan}, ${day} gacha`,
    openings: "Ochilgan yozuvlar", openingsNote: "Kimning yozuvlari qaysi kuni ochilgani bir yil saqlanadi. Bu odamlarga “Ma’lumotlaringiz” sahifasida va’da qilingan.", noOpenings: "Hali hech kimning yozuvlari ochilmagan.", notListed: "Ro‘yxatda yo‘q",
    all: "Barcha hisoblar", missing: "Hisob topilmadi", missingText: "Bu odam yozib borishni to‘xtatgan, hisobini o‘chirgan yoki havola noto‘g‘ri.", person: "Hisob", personNote: "Rozilikdan oldingi tashriflar yozilmagan.",
    username: "Username", noUsername: "Yo‘q", history: "Matnlar tarixi", historyOn: "Yoqilgan. Undagi matnlar panelda ko‘rinmaydi.", historyOff: "O‘chirilgan", noHistory: "Saytda yoqilmagan", plan: "Tarif",
    browsers: "Brauzerlar", browsersNote: "Rozilikdan keyin ko‘ringan brauzerlar. Undan oldingi kirishlar bu yerda bo‘lmasligi mumkin.", own: "Bu sizning hisobingiz. Boshqa brauzerlarda hisob sahifasi orqali chiqasiz.", end: "Hisobdan chiqarish", endFor: device => `Hisobdan chiqarish: ${device}`,
    endAll: "Hamma joyda hisobdan chiqarish", endAllQuestion: name => `${name} barcha brauzerlarda hisobdan chiqarilsinmi? Qayta kirish uchun Telegram kerak bo‘ladi.`, endAllYes: "Ha, chiqarilsin", cancel: "Bekor qilish",
    endedOne: "O‘sha brauzerda hisobdan chiqarildi.", endedAll: "Barcha brauzerlarda hisobdan chiqarildi.", noBrowsers: "Ro‘yxatda brauzer yo‘q.", hiddenBrowsers: "Rozilikdan oldingi kirishlar hali ochiq bo‘lishi mumkin. Pastdagi tugma ularni ham yopadi.",
    visits: "Oxirgi 30 kundagi tashriflar", actions: "Oxirgi 30 kundagi amallar", none: "Hozircha yozuv yo‘q.", lastOnly: most => `Faqat oxirgi ${most} tasi saqlanadi.`,
    cookies: "Cookie fayllari", cookiesText: "Sayt bu odamning brauzeriga quyidagi cookie’larni qo‘yadi. Qiymatlari saqlanmaydi va ko‘rsatilmaydi: kirish cookie’sining qiymatini bilgan odam bu hisobga kira olardi.",
    signInCookie: "Hisobga kirganini eslab turadi. Yuqoridagi har bir brauzerda bor.", visitsCookie: "Tashriflar yozilishiga rozi ekanini bildiradi. Oxirgi tashrif vaqti ko‘ringan brauzerlarda bor.", adminCookie: "Shu panelni 12 soat ochiq tutadi. Faqat panel ochilgan brauzerda bor.",
    gone: "Bu brauzer yoki hisob endi yo‘q. Sahifani yangilang.", failed: "Bajarilmadi. Internetni tekshirib, qayta urinib ko‘ring.",
  },
  ru: {
    holidays: "Праздники", accounts: "Аккаунты", sections: "Разделы панели",
    intro: "Люди, которые вошли через Telegram и согласились на запись посещений. Остальных здесь нет. Время ташкентское.",
    off: "Запись не включена, и сайт никого не спрашивает о согласии. Заполните в Vercel настройки PRIVACY_OPERATOR, PRIVACY_CONTACT и PRIVACY_DATABASE_COUNTRY.",
    find: "Имя, @username или ID", count: accounts => `Аккаунтов: ${accounts}. Всего поместится ${MAX_ACCOUNTS}.`, nobody: "Пока никто не дал согласия.", noMatch: "Такого аккаунта нет.", unnamed: id => `Без имени, ID ${id}`,
    lastVisit: "Последнее посещение", since: "Согласие дано", older: "Согласие дано на прежние условия. Пока человек не согласится на новые, ничего не записывается.", free: "Бесплатный тариф", until: (plan, day) => `${plan} до ${day}`,
    openings: "Открытые записи", openingsNote: "Чьи записи и в какой день открывали, хранится год. Это обещано людям на странице «Ваши данные».", noOpenings: "Ничьи записи пока не открывали.", notListed: "Больше нет в списке",
    all: "Все аккаунты", missing: "Аккаунт не найден", missingText: "Человек остановил запись, удалил аккаунт, или ссылка неверна.", person: "Аккаунт", personNote: "Посещения до согласия не записывались.",
    username: "Username", noUsername: "Нет", history: "История текстов", historyOn: "Включена. Тексты из неё в панели не видны.", historyOff: "Выключена", noHistory: "На сайте не включена", plan: "Тариф",
    browsers: "Браузеры", browsersNote: "Браузеры, которые появились после согласия. Более ранних входов здесь может не быть.", own: "Это ваш аккаунт. В других браузерах можно выйти на странице аккаунта.", end: "Завершить сеанс", endFor: device => `Завершить сеанс: ${device}`,
    endAll: "Завершить все сеансы", endAllQuestion: name => `Завершить все сеансы: ${name}? Чтобы войти снова, понадобится Telegram.`, endAllYes: "Да, завершить", cancel: "Отмена",
    endedOne: "Сеанс в том браузере завершён.", endedAll: "Все сеансы завершены.", noBrowsers: "В списке нет браузеров.", hiddenBrowsers: "Входы до согласия могут быть ещё открыты. Кнопка ниже завершит и их.",
    visits: "Посещения за последние 30 дней", actions: "Действия за последние 30 дней", none: "Пока записей нет.", lastOnly: most => `Хранятся только последние ${most}.`,
    cookies: "Файлы cookie", cookiesText: "Сайт ставит в браузер этого человека такие файлы cookie. Их значения не хранятся и не показываются: зная значение cookie для входа, можно было бы войти в этот аккаунт.",
    signInCookie: "Помнит, что человек вошёл. Есть в каждом браузере из списка.", visitsCookie: "Отмечает согласие на запись посещений. Есть в браузерах, где видно последнее посещение.", adminCookie: "Держит эту панель открытой 12 часов. Есть только в браузере, где открыта панель.",
    gone: "Этого браузера или аккаунта больше нет. Обновите страницу.", failed: "Не получилось. Проверьте интернет и попробуйте снова.",
  },
  en: {
    holidays: "Holidays", accounts: "Accounts", sections: "Panel sections",
    intro: "People who signed in with Telegram and agreed to a record of their visits. Nobody else is listed here. Times are Tashkent time.",
    off: "Recording is not switched on, and the site asks nobody for consent. Fill in the settings PRIVACY_OPERATOR, PRIVACY_CONTACT and PRIVACY_DATABASE_COUNTRY in Vercel.",
    find: "Name, @username or ID", count: accounts => `Accounts: ${accounts}. There is room for ${MAX_ACCOUNTS}.`, nobody: "Nobody has agreed yet.", noMatch: "There is no such account.", unnamed: id => `No name, ID ${id}`,
    lastVisit: "Last visit", since: "Agreed", older: "Agreed to earlier terms. Nothing is recorded until this person agrees to the new ones.", free: "Free plan", until: (plan, day) => `${plan} until ${day}`,
    openings: "Records opened", openingsNote: "Whose records were opened on which day is kept for a year. The page “Your data” promises this to people.", noOpenings: "Nobody’s records have been opened yet.", notListed: "No longer in the list",
    all: "All accounts", missing: "Account not found", missingText: "This person stopped the recording or deleted the account, or the link is wrong.", person: "Account", personNote: "Visits from before the consent were not recorded.",
    username: "Username", noUsername: "None", history: "History of texts", historyOn: "On. The panel doesn’t show the texts in it.", historyOff: "Off", noHistory: "Not switched on for the site", plan: "Plan",
    browsers: "Browsers", browsersNote: "Browsers seen since the consent. Earlier sign-ins may be missing here.", own: "This is your own account. You can sign out other browsers on the account page.", end: "End sign-in", endFor: device => `End sign-in: ${device}`,
    endAll: "End every sign-in", endAllQuestion: name => `Sign ${name} out in every browser? Signing in again takes Telegram.`, endAllYes: "Yes, sign out", cancel: "Cancel",
    endedOne: "That browser is signed out.", endedAll: "Every browser is signed out.", noBrowsers: "No browser is on the list.", hiddenBrowsers: "Sign-ins from before the consent may still be open. The button below ends them too.",
    visits: "Visits in the last 30 days", actions: "Actions in the last 30 days", none: "Nothing recorded yet.", lastOnly: most => `Only the last ${most} are kept.`,
    cookies: "Cookies", cookiesText: "The site sets these cookies in this person’s browser. Their values are neither stored nor shown: whoever knew the value of the sign-in cookie could enter this account.",
    signInCookie: "Remembers that the person signed in. It is in every browser listed.", visitsCookie: "Marks the consent to a record of visits. It is in the browsers that show a last visit.", adminCookie: "Keeps this panel open for 12 hours. It is only in the browser where the panel is open.",
    gone: "That browser or account is no longer there. Reload the page.", failed: "That didn’t work. Check your connection and try again.",
  },
};
