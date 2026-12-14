import { extractUzDates } from "./extractors.ts";
import { calendarDate } from "./temporal.ts";
import { cyrillicToLatin1995 } from "./uz-script.ts";

const EN_MONTHS = "january february march april may june july august september october november december".split(" ");
const RU_MONTHS = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split(" ");
const NAMED_DAY = new RegExp(
  "(?<![\\p{L}\\p{N}])(?:(\\d{1,2})\\s+(" + [...EN_MONTHS, ...RU_MONTHS].join("|") +
  ")|(" + EN_MONTHS.join("|") + ")\\s+(\\d{1,2}))(?:,?\\s+(\\d{4}))?(?![\\p{L}\\p{N}])", "giu");
const NUMERIC_DAY = /(?<![\p{L}\d])(?:\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-./]\d{1,2}[-./]\d{2,4})(?!\d)/gu;
const YEAR_PERIOD = /(?<!\p{L})(?:in|by|during|from|until|в|за|до|с)\s+\d{4}(?!\d|[./-]\d)/iu;
const UZ_DAY = /(?<!\d)\d{1,2}[-\s]?(?:yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|senty?abr|okty?abr|noyabr|dekabr)(?!\p{L})/u;

// Only a single unambiguous calendar day can anchor a historical lookup. Relative
// expressions require the publication context and stay with the evidence checks.
export function claimDay(text: string) {
  const dates = extractUzDates(text);
  let ambiguous = YEAR_PERIOD.test(text);
  let found: { asOf: string; span: readonly [number, number] } | undefined;
  const add = (asOf: string, span: readonly [number, number]) => {
    if (found || !calendarDate(asOf)) ambiguous = true;
    else found = { asOf, span };
  };
  let relative = 0;
  for (const d of dates) {
    if (d.kind === "relative" && /^P-?\d+D$/u.test(d.value)) relative++;
    else if (d.kind === "date" && !d.relation) add(d.value, d.span);
    else ambiguous = true;
  }
  // Extractors skip impossible days. Never reinterpret a malformed date as an undated assertion.
  for (const m of text.matchAll(NUMERIC_DAY)) {
    if (/^\d{4}-\d{2}-\d{2}$/u.test(m[0])) add(m[0], [m.index, m.index + m[0].length]);
    else if (!/^\d{1,2}\.\d{1,2}\.\d{4}$/u.test(m[0]) || found?.span[0] !== m.index) ambiguous = true;
  }
  for (const m of text.matchAll(NAMED_DAY)) {
    if (found?.span[0] === m.index) continue; // "12 May 2026" is also valid Uzbek.
    const name = (m[2] ?? m[3]).toLowerCase();
    const month = Math.max(EN_MONTHS.indexOf(name), RU_MONTHS.indexOf(name)) + 1;
    const day = m[1] ?? m[4];
    add([m[5], String(month).padStart(2, "0"), day.padStart(2, "0")].join("-"), [m.index, m.index + m[0].length]);
  }
  if (!found && UZ_DAY.test(cyrillicToLatin1995(text.toLowerCase()))) ambiguous = true;
  if (relative > 1 || relative && found) ambiguous = true;
  return { asOf: ambiguous ? null : found?.asOf ?? null, span: ambiguous ? null : found?.span ?? null, ambiguous };
}
