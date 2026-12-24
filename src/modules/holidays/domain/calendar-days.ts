import type { CalendarHoliday } from "./calendar.ts";

/**
 * The holidays that come by themselves: the ten of Uzbekistan and four from elsewhere.
 *
 * The Uzbek ones are those of article 208 of the Labour Code (https://lex.uz/uz/docs/-6257288) and Defenders of the
 * Motherland Day (https://lex.uz/docs/112115), the only one of the ten that is not a day off. Feasts that follow the moon
 * stand here year by year, looked up on 24 December 2026 and never calculated: the calendar built into Node.js is a day off
 * for the Chinese New Year of 2027. See docs/ADMIN.md for the sources and for what to do when the lists end.
 */
export const HOLIDAY_CALENDAR: readonly CalendarHoliday[] = [
  { id: "auto-new-year", names: { uz: "Yangi yil", ru: "Новый год", en: "New Year" }, decoration: "snow", day: "01-01", before: 7, after: 4 },
  { id: "auto-defenders", names: { uz: "Vatan himoyachilari kuni", ru: "День защитников Родины", en: "Defenders of the Motherland Day" }, decoration: "ribbons", day: "01-14" },
  {
    id: "auto-chinese-new-year", names: { uz: "Xitoy Yangi yili", ru: "Китайский Новый год", en: "Chinese New Year" }, decoration: "dragon", before: 1, after: 6,
    day: { 2027: "2027-02-06", 2028: "2028-01-26", 2029: "2029-02-13", 2030: "2030-02-03", 2031: "2031-01-23", 2032: "2032-02-11", 2033: "2033-01-31", 2034: "2034-02-19", 2035: "2035-02-08", 2036: "2036-01-28" },
  },
  { id: "auto-valentine", names: { uz: "Sevishganlar kuni", ru: "День святого Валентина", en: "Valentine’s Day" }, decoration: "hearts", day: "02-14", before: 1 },
  { id: "auto-women", names: { uz: "Xotin-qizlar kuni", ru: "День женщин", en: "Women’s Day" }, decoration: "tulips", day: "03-08", before: 1 },
  { id: "auto-navruz", names: { uz: "Navro‘z", ru: "Навруз", en: "Navruz" }, decoration: "blossom", day: "03-21", before: 1, after: 2 },
  {
    id: "auto-ramazon-hayit", names: { uz: "Ramazon hayiti", ru: "Рамазан хайит", en: "Ramazon Hayit (Eid al-Fitr)" }, decoration: "crescent", after: 2, announced: true,
    day: { 2027: "2027-03-09", 2028: "2028-02-26", 2029: "2029-02-14", 2030: "2030-02-04", 2031: "2031-01-24", 2032: "2032-01-14" },
  },
  {
    id: "auto-qurbon-hayit", names: { uz: "Qurbon hayiti", ru: "Курбан хайит", en: "Qurbon Hayit (Eid al-Adha)" }, decoration: "crescent", after: 2, announced: true,
    day: { 2027: "2027-05-16", 2028: "2028-05-05", 2029: "2029-04-24", 2030: "2030-04-13", 2031: "2031-04-02", 2032: "2032-03-22" },
  },
  { id: "auto-memory", names: { uz: "Xotira va qadrlash kuni", ru: "День памяти и почестей", en: "Day of Memory and Honour" }, decoration: "storks", day: "05-09" },
  { id: "auto-independence", names: { uz: "Mustaqillik kuni", ru: "День независимости", en: "Independence Day" }, decoration: "fireworks", day: "09-01", before: 1, after: 1 },
  { id: "auto-teachers", names: { uz: "O‘qituvchi va murabbiylar kuni", ru: "День учителя и наставника", en: "Teachers’ and Mentors’ Day" }, decoration: "leaves", day: "10-01" },
  {
    id: "auto-diwali", names: { uz: "Divali", ru: "Дивали", en: "Diwali" }, decoration: "lamps", before: 1, after: 1,
    day: { 2027: "2027-10-29", 2028: "2028-10-17", 2029: "2029-11-05", 2030: "2030-10-26", 2031: "2031-11-14", 2032: "2032-11-02", 2033: "2033-10-22", 2034: "2034-11-10", 2035: "2035-10-30", 2036: "2036-10-18" },
  },
  { id: "auto-halloween", names: { uz: "Xellouin", ru: "Хэллоуин", en: "Halloween" }, decoration: "pumpkins", day: "10-31", before: 1 },
  { id: "auto-constitution", names: { uz: "Konstitutsiya kuni", ru: "День Конституции", en: "Constitution Day" }, decoration: "ribbons", day: "12-08" },
];
