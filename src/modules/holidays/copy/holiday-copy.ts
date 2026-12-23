import type { AppLocale } from "../../../../lib/i18n.ts";
import type { Decoration, HolidayNames } from "../domain/holiday.ts";

/** What each decoration is called in the panel and in the preview bar. */
export const decorationNames: Record<AppLocale, Record<Decoration, string>> = {
  uz: { snow: "Qor va chiroqlar", dragon: "Qizil ajdar", blossom: "Gullagan o‘rik", fireworks: "Mushakbozlik", crescent: "Hilol va yulduzlar" },
  ru: { snow: "Снег и гирлянда", dragon: "Красный дракон", blossom: "Цветущий абрикос", fireworks: "Салют", crescent: "Полумесяц и звёзды" },
  en: { snow: "Snow and lights", dragon: "Red dragon", blossom: "Apricot blossom", fireworks: "Fireworks", crescent: "Crescent and stars" },
};

/** The holiday each decoration was drawn for. The form suggests these names; the dates are always the admin's own. */
export const suggestedNames: Record<Decoration, HolidayNames> = {
  snow: { uz: "Yangi yil", ru: "Новый год", en: "New Year" },
  dragon: { uz: "Xitoy Yangi yili", ru: "Китайский Новый год", en: "Chinese New Year" },
  blossom: { uz: "Navro‘z", ru: "Навруз", en: "Navruz" },
  fireworks: { uz: "Mustaqillik kuni", ru: "День независимости", en: "Independence Day" },
  crescent: { uz: "Hayit bayrami", ru: "Хайит", en: "Hayit (Eid)" },
};

export const holidayCopy = {
  uz: {
    switchTitle: "Bayram bezagi", now: (name: string) => `Hozir: ${name}. Tanlov shu brauzerda saqlanadi.`, note: "Bayram kunlari sahifa bezatiladi. Tanlov shu brauzerda saqlanadi.",
    preview: (decoration: string) => `Ko‘rib chiqish: ${decoration}. Buni faqat siz ko‘ryapsiz.`, home: "Bosh sahifada ko‘rish", panel: "Panelga qaytish", stop: "To‘xtatish",
  },
  ru: {
    switchTitle: "Праздничное оформление", now: (name: string) => `Сейчас: ${name}. Выбор хранится в этом браузере.`, note: "В праздники страница украшена. Выбор хранится в этом браузере.",
    preview: (decoration: string) => `Предпросмотр: ${decoration}. Видите только вы.`, home: "Посмотреть на главной", panel: "Вернуться в панель", stop: "Остановить",
  },
  en: {
    switchTitle: "Holiday decoration", now: (name: string) => `Now: ${name}. The choice is kept in this browser.`, note: "The page is decorated on holidays. The choice is kept in this browser.",
    preview: (decoration: string) => `Preview: ${decoration}. Only you can see this.`, home: "See it on the main page", panel: "Back to the panel", stop: "Stop",
  },
};
