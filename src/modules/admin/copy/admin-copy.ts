import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { HolidayProblem, HolidayStatus } from "#src/modules/holidays/domain/holiday.ts";
import type { AdminAction } from "../domain/admin-log.ts";

interface AdminCopy {
  title: string; intro: string; back: string;
  confirmTitle: string; confirmText: string; unavailable: string;
  holidays: string; none: string; status: Record<HolidayStatus, string>;
  show: string; showFor: (name: string) => string; preview: string; stop: string; change: string; remove: string;
  confirmRemove: (name: string) => string; yesRemove: string; cancel: string;
  expected: string; changed: string; changeDates: string; usualDates: string;
  add: string; changeTitle: string; decoration: string; names: string; from: string; to: string; daysNote: string; save: string;
  saved: string; removed: string;
  problems: Record<HolidayProblem, string>;
  errors: Record<"confirm" | "signedOut" | "unavailable" | "limited" | "full" | "missing" | "other", string>;
  log: string; actions: Record<AdminAction, string>; account: string;
}

export const adminCopy: Record<AppLocale, AdminCopy> = {
  uz: {
    title: "Boshqaruv paneli", intro: "Bayramlar o‘z kunida o‘zi yoqiladi va o‘zi o‘chadi, Toshkent vaqti bilan. Keraksizini shu yerda o‘chirib qo‘ying.", back: "Hisobga qaytish",
    confirmTitle: "Telegram orqali tasdiqlang", confirmText: "Panel har 12 soatda yangi tasdiqni so‘raydi va bir vaqtda faqat bitta brauzerda ochiq turadi. Boshqa qurilmada ochiq qolgan bo‘lsa, shu yerda tasdiqlang: u yerda panel yopiladi.",
    unavailable: "Ma’lumotlar bazasi javob bermayapti. Birozdan keyin sahifani yangilang.",
    holidays: "Bayramlar", none: "Hali bayram yo‘q.",
    status: { shown: "Hozir saytda", covered: "Hozir boshqa bayram ko‘rinadi", planned: "Rejalashtirilgan", ended: "Tugagan", off: "Yoqilmagan" },
    show: "Saytda ko‘rsatish", showFor: name => `${name}: saytda ko‘rsatish`, preview: "Ko‘rib chiqish", stop: "To‘xtatish", change: "O‘zgartirish", remove: "O‘chirish",
    confirmRemove: name => `“${name}” o‘chirilsinmi? Uni qaytarib bo‘lmaydi.`, yesRemove: "Ha, o‘chirilsin", cancel: "Bekor qilish",
    expected: "Taxminiy sana. Rasmiy kun boshqacha bo‘lsa, o‘zgartiring.", changed: "Kunlarini siz o‘zgartirgansiz.", changeDates: "Kunlarini o‘zgartirish", usualDates: "Odatdagi kunlar",
    add: "Bayram qo‘shish", changeTitle: "Bayramni o‘zgartirish", decoration: "Bezak", names: "Bayram nomi", from: "Birinchi kun", to: "Oxirgi kun", daysNote: "Toshkent vaqti bilan, ikkala kun ham kiradi.", save: "Saqlash",
    saved: "Saqlandi. Sayt besh daqiqa ichida yangilanadi.", removed: "O‘chirildi. Sayt besh daqiqa ichida yangilanadi.",
    problems: { choose: "Bezakni tanlang.", empty: "Nomini yozing.", long: "Ko‘pi bilan 60 ta belgi yozing.", date: "Sanani tanlang.", order: "Oxirgi kun birinchi kundan oldin bo‘lmasin.", length: "Bayram 120 kundan uzoq bo‘lmasin.", far: "Sana odatdagidan 45 kundan ortiq uzoqlashmasin." },
    errors: {
      confirm: "Panel yopildi: 12 soat tugadi yoki u boshqa brauzerda ochildi. Sahifani yangilang va Telegram orqali qayta tasdiqlang.", signedOut: "Siz hisobdan chiqqansiz. Hisob sahifasida qayta kiring.", unavailable: "Ma’lumotlar bazasi javob bermayapti. Birozdan keyin qayta urinib ko‘ring.", limited: "Amallar juda ko‘p. Bir daqiqadan keyin qayta urinib ko‘ring.", full: "40 ta bayram bor. Yangisi uchun eskisini o‘chiring.",
      missing: "Bu bayram allaqachon o‘chirilgan. Sahifani yangilang.", other: "Saqlanmadi. Internetni tekshirib, qayta urinib ko‘ring.",
    },
    log: "Oxirgi amallar", actions: { "sign-in": "Panelga kirildi", "holiday-add": "Qo‘shildi", "holiday-change": "O‘zgartirildi", "holiday-on": "Yoqildi", "holiday-off": "To‘xtatib qo‘yildi", "holiday-remove": "O‘chirildi", "session-end": "Bitta brauzerda hisobdan chiqarildi", "sessions-end": "Hamma joyda hisobdan chiqarildi", "account-erase": "O‘chirilgan hisobning yozuvlari yo‘q qilindi" }, account: "hisob",
  },
  ru: {
    title: "Панель управления", intro: "Праздники сами включаются в свои дни и сами выключаются, по ташкентскому времени. Ненужный можно выключить здесь.", back: "В аккаунт",
    confirmTitle: "Подтвердите вход через Telegram", confirmText: "Панель просит новое подтверждение каждые 12 часов и открыта только в одном браузере. Если она осталась открытой на другом устройстве, подтвердите вход здесь: там она закроется.",
    unavailable: "База данных не отвечает. Обновите страницу чуть позже.",
    holidays: "Праздники", none: "Праздников пока нет.",
    status: { shown: "Сейчас на сайте", covered: "Сейчас показан другой праздник", planned: "Запланирован", ended: "Завершён", off: "Выключен" },
    show: "Показывать на сайте", showFor: name => `${name}: показывать на сайте`, preview: "Посмотреть", stop: "Остановить", change: "Изменить", remove: "Удалить",
    confirmRemove: name => `Удалить «${name}»? Вернуть его будет нельзя.`, yesRemove: "Да, удалить", cancel: "Отмена",
    expected: "Примерная дата. Если официально объявят другой день, измените её.", changed: "Вы изменили эти дни.", changeDates: "Изменить дни", usualDates: "Обычные дни",
    add: "Добавить праздник", changeTitle: "Изменить праздник", decoration: "Оформление", names: "Название праздника", from: "Первый день", to: "Последний день", daysNote: "По ташкентскому времени, оба дня включительно.", save: "Сохранить",
    saved: "Сохранено. Сайт обновится в течение пяти минут.", removed: "Удалено. Сайт обновится в течение пяти минут.",
    problems: { choose: "Выберите оформление.", empty: "Введите название.", long: "Не больше 60 символов.", date: "Укажите дату.", order: "Последний день не может быть раньше первого.", length: "Праздник не может длиться больше 120 дней.", far: "Дату можно сдвинуть не больше чем на 45 дней." },
    errors: {
      confirm: "Панель закрылась: прошло 12 часов или её открыли в другом браузере. Обновите страницу и снова подтвердите вход через Telegram.", signedOut: "Вы вышли из аккаунта. Войдите снова на странице аккаунта.", unavailable: "База данных не отвечает. Попробуйте ещё раз чуть позже.", limited: "Слишком много действий. Попробуйте через минуту.", full: "Уже 40 праздников. Удалите старый, чтобы добавить новый.",
      missing: "Этот праздник уже удалён. Обновите страницу.", other: "Не сохранено. Проверьте интернет и попробуйте снова.",
    },
    log: "Последние действия", actions: { "sign-in": "Вход в панель", "holiday-add": "Добавлен", "holiday-change": "Изменён", "holiday-on": "Включён", "holiday-off": "Выключен", "holiday-remove": "Удалён", "session-end": "Завершён сеанс в одном браузере", "sessions-end": "Завершены все сеансы", "account-erase": "Стёрты записи удалённого аккаунта" }, account: "аккаунт",
  },
  en: {
    title: "Admin panel", intro: "Holidays turn on and off by themselves on their days, Tashkent time. Switch off any you don’t want.", back: "Back to account",
    confirmTitle: "Confirm with Telegram", confirmText: "The panel asks for a fresh confirmation every 12 hours and is open in one browser at a time. If you left it open on another device, confirm here and it closes there.",
    unavailable: "The database isn’t answering. Reload the page in a little while.",
    holidays: "Holidays", none: "No holidays yet.",
    status: { shown: "On the site now", covered: "Another holiday is showing", planned: "Planned", ended: "Ended", off: "Off" },
    show: "Show on the site", showFor: name => `${name}: show on the site`, preview: "Preview", stop: "Stop", change: "Change", remove: "Delete",
    confirmRemove: name => `Delete “${name}”? It can’t be brought back.`, yesRemove: "Yes, delete", cancel: "Cancel",
    expected: "Expected date. If the official day is different, change it.", changed: "You changed these dates.", changeDates: "Change dates", usualDates: "Usual dates",
    add: "Add a holiday", changeTitle: "Change the holiday", decoration: "Decoration", names: "Holiday name", from: "First day", to: "Last day", daysNote: "Tashkent time, both days included.", save: "Save",
    saved: "Saved. The site updates within five minutes.", removed: "Deleted. The site updates within five minutes.",
    problems: { choose: "Choose a decoration.", empty: "Enter a name.", long: "Use 60 characters or fewer.", date: "Choose a date.", order: "The last day can’t be before the first.", length: "A holiday can last 120 days at most.", far: "The date can move by 45 days at most." },
    errors: {
      confirm: "The panel has closed: the 12 hours are over, or it was opened in another browser. Reload the page and confirm with Telegram again.", signedOut: "You have signed out. Sign in again on the account page.", unavailable: "The database isn’t answering. Try again in a little while.", limited: "Too many actions. Try again in a minute.", full: "There are already 40 holidays. Delete an old one to add another.",
      missing: "This holiday was already deleted. Reload the page.", other: "That wasn’t saved. Check your connection and try again.",
    },
    log: "Latest actions", actions: { "sign-in": "Signed in to the panel", "holiday-add": "Added", "holiday-change": "Changed", "holiday-on": "Switched on", "holiday-off": "Switched off", "holiday-remove": "Deleted", "session-end": "Signed out in one browser", "sessions-end": "Signed out everywhere", "account-erase": "Erased the records of a deleted account" }, account: "account",
  },
};
