import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { Decoration, HolidayNames } from "../domain/holiday.ts";

/** What each decoration is called in the panel and in the preview bar. */
export const decorationNames: Record<AppLocale, Record<Decoration, string>> = {
  uz: {
    snow: "Qor va chiroqlar", ribbons: "Bayroq ranglari", dragon: "Qizil ajdar", hearts: "Yurakchalar", tulips: "Lolalar", blossom: "Gullagan o‘rik",
    crescent: "Hilol va yulduzlar", storks: "Oq laylaklar", fireworks: "Mushakbozlik", leaves: "Chinor barglari va kitob", pumpkins: "Qovoqlar", lamps: "Moychiroqlar",
  },
  ru: {
    snow: "Снег и гирлянда", ribbons: "Цвета флага", dragon: "Красный дракон", hearts: "Сердечки", tulips: "Тюльпаны", blossom: "Цветущий абрикос",
    crescent: "Полумесяц и звёзды", storks: "Белые аисты", fireworks: "Салют", leaves: "Листья чинары и книга", pumpkins: "Тыквы", lamps: "Масляные лампы",
  },
  en: {
    snow: "Snow and lights", ribbons: "Flag colours", dragon: "Red dragon", hearts: "Hearts", tulips: "Tulips", blossom: "Apricot blossom",
    crescent: "Crescent and stars", storks: "White storks", fireworks: "Fireworks", leaves: "Plane leaves and a book", pumpkins: "Pumpkins", lamps: "Oil lamps",
  },
};

/** The holiday each decoration was drawn for. The form suggests these names; the dates are always the admin's own. */
export const suggestedNames: Record<Decoration, HolidayNames> = {
  ribbons: { uz: "Bayroq kuni", ru: "День флага", en: "Flag Day" },
  hearts: { uz: "Sevishganlar kuni", ru: "День святого Валентина", en: "Valentine’s Day" },
  tulips: { uz: "Xotin-qizlar kuni", ru: "День женщин", en: "Women’s Day" },
  storks: { uz: "Xotira va qadrlash kuni", ru: "День памяти и почестей", en: "Day of Memory and Honour" },
  leaves: { uz: "O‘qituvchi va murabbiylar kuni", ru: "День учителя и наставника", en: "Teachers’ and Mentors’ Day" },
  pumpkins: { uz: "Xellouin", ru: "Хэллоуин", en: "Halloween" },
  lamps: { uz: "Divali", ru: "Дивали", en: "Diwali" },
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
