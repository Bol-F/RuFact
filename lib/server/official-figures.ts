import { cyrillicToLatin1995 } from "../verify/uz-script.ts";
import { tashkentDate } from "../verify/temporal.ts";
import { createAbortScope } from "./abort-scope.ts";
import { readBoundedText } from "./bounded-text.ts";
import { dateMentions, monthsIn } from "../verify/language/dates.ts";
import type { ReferencePage } from "./wikipedia-search.ts";

/**
 * Two figures that people often quote have an official table that a program can read without a key: the exchange rate
 * (Central Bank) and the resident population (statistics committee). A claim about one of them gets that table as one
 * more source beside the web search. It only adds evidence: the judge decides, and any failure adds nothing.
 *
 * The committee's other tables were looked at and left out: most stop in 2022 or 2023, and the yearly price index
 * differs from the inflation the committee itself announced.
 */
const TIMEOUT_MS = 2_500;
const MAX_RESPONSE_BYTES = 64_000;
const HOUR = 3_600_000;
const MAX_CACHED = 100;

const POPULATION_URL = "https://api.stat.uz/api/v1.0/data/doimiy-aholi-soni?lang=uz&format=json";
const rateUrl = (code: Currency, date: string) => `https://cbu.uz/uz/arkhiv-kursov-valyut/json/${code}/${date}/`;

type Currency = "USD" | "EUR" | "RUB";
type Language = "uz" | "ru" | "en";

const CURRENCIES: [Currency, RegExp][] = [
  ["USD", /(?<!\p{L})(?:usd|dollar\p{L}*|доллар\p{L}*)(?!\p{L})|\$/iu],
  ["EUR", /(?<!\p{L})(?:eur|euros?|yevro\p{L}*|evro\p{L}*|евро\p{L}*)(?!\p{L})|€/iu],
  ["RUB", /(?<!\p{L})(?:rub|rubl\p{L}*|roubles?|rubles?|рубл\p{L}*)(?!\p{L})/iu],
];
const NAMES: Record<Language, Record<Currency, string>> = {
  uz: { USD: "AQSH dollari", EUR: "yevro", RUB: "Rossiya rubli" },
  ru: { USD: "доллар США", EUR: "евро", RUB: "российский рубль" },
  en: { USD: "US dollar", EUR: "euro", RUB: "Russian rouble" },
};
const RATE_WORD = /(?<!\p{L})(?:kurs\p{L}*|курс\p{L}*|exchange rates?|official rates?|rate of the)(?!\p{L})/iu;
const EQUATION = /(?<!\p{N})1 ?(?:\p{L}+ ){1,3}?(?:=|—|–|-) ?\d/u;
const SOM = /(?<!\p{L})(?:so[ʻʼ‘’'`´]?m\p{L}*|сўм\p{L}*|сум\p{L}*|uzs|soums?|sums?)(?!\p{L})/iu;

const UZBEKISTAN = /o[ʻʼ‘’'`´]?zbekiston|ўзбекистон|узбекистан|uzbekistan/iu;
const PEOPLE = /(?<!\p{L})(?:aholi(?:si|sining|ning)?|аҳоли(?:си|сининг|нинг)?|населени[еяю]|population)(?!\p{L})/iu;
const COUNT = /\d[\d .,\u00a0]*(?:million|mln|milyon|миллион|млн|ming|минг|тыс)|\d{1,3}(?:[ .,\u00a0]\d{3}){2}|\d{7,}/iu;
/** A share, a figure per head, an age, a region or the census is another table. */
const OTHER_COUNT = /ro[ʻʼ‘’'`´]?yxat|рўйхат|перепис|census|jon boshiga|жон бошига|на душу|per capita|umr ko|умр кў|life expectancy|продолжительност|foiz|фоиз|процент|percent|%/iu;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const iso = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** Which rate a text is about, or null. A text that names two currencies or two days is left to the web search. */
export function rateAsked(text: string, today: string): { code: Currency; date: string } | null {
  if (!SOM.test(text) || !/\d/u.test(text) || !(RATE_WORD.test(text) || EQUATION.test(text))) return null;
  const codes = CURRENCIES.filter(([, words]) => words.test(text)).map(([code]) => code);
  if (codes.length !== 1) return null;
  const mentioned = dateMentions(text);
  const days = new Set(mentioned.flatMap(({ year, month, day }) => month && day ? [iso(year, month, day)] : []));
  // "In 2024" or "on 5 December" without a year does not say which day's rate is meant.
  if (days.size > 1 || (days.size === 0 && (mentioned.length > 0 || monthsIn(text).length > 0))) return null;
  const date = [...days][0] ?? today;
  return date > today || date < "1994-07-01" ? null : { code: codes[0], date };
}

export function populationAsked(text: string) {
  return UZBEKISTAN.test(text) && PEOPLE.test(text) && COUNT.test(text) && !OTHER_COUNT.test(text);
}

/** Each figure as its table gives it, for one table and one day. It holds nothing about who asked or what for. */
const cache = new Map<string, { until: number; page: unknown }>();
export const forgetOfficialFigures = () => cache.clear();

interface OfficialRequest {
  text: string;
  language: Language;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  now?: () => number;
}

/** `usable` says whether the answer is a table we can read. Only such an answer is kept: a passing fault is asked again. */
async function table(url: string, keepMs: number, usable: (page: unknown) => boolean, { signal, timeoutMs = TIMEOUT_MS, fetchImpl = fetch, now = Date.now }: OfficialRequest): Promise<unknown> {
  const known = cache.get(url);
  if (known && known.until > now()) return known.page;
  const scope = createAbortScope(signal, timeoutMs);
  try {
    const response = await fetchImpl(url, { method: "GET", cache: "no-store", redirect: "error", signal: scope.signal, headers: { Accept: "application/json" } });
    if (!response.ok) { await response.body?.cancel().catch(() => {}); return null; }
    const page: unknown = JSON.parse(await readBoundedText(response, { maxBytes: MAX_RESPONSE_BYTES, signal: scope.signal }));
    if (!usable(page)) return null;
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value as string);
    cache.set(url, { until: now() + keepMs, page });
    return page;
  } catch {
    return null;
  } finally {
    scope.cleanup();
  }
}

/** The rate in the Central Bank's archive for a day. Null when the answer is not exactly what the archive is known to give. */
export function ratePage(body: unknown, code: Currency, date: string, language: Language): ReferencePage | null {
  const row = Array.isArray(body) && body.length === 1 ? body[0] : null;
  if (!isRecord(row) || row.Ccy !== code || typeof row.Rate !== "string" || !/^\d{1,10}(?:\.\d{1,6})?$/u.test(row.Rate) || Number(row.Rate) <= 0 ||
      typeof row.Nominal !== "string" || !/^[1-9]\d{0,5}$/u.test(row.Nominal) || typeof row.Date !== "string") return null;
  const set = /^(\d\d)\.(\d\d)\.(\d{4})$/u.exec(row.Date);
  const since = set ? `${set[3]}-${set[2]}-${set[1]}` : "";
  // The rate of a day is the last one set by then. A gap of weeks means that the archive answered about something else.
  const gap = Date.parse(date) - Date.parse(since);
  if (!(gap >= 0 && gap <= 14 * 24 * HOUR)) return null;
  const pair = `${row.Nominal} ${NAMES[language][code]} (${code}) = ${row.Rate}`;
  return {
    url: rateUrl(code, date),
    title: { uz: "Markaziy bank: rasmiy valyuta kursi", ru: "Центральный банк: официальный курс валюты", en: "Central Bank: official exchange rate" }[language],
    content: {
      uz: `Oʻzbekiston Respublikasi Markaziy bankining ${date} sanasidagi rasmiy kursi: ${pair} soʻm. Bu kurs ${since} sanasidan belgilangan.`,
      ru: `Официальный курс Центрального банка Республики Узбекистан на ${date}: ${pair} сум. Этот курс установлен с ${since}.`,
      en: `Official rate of the Central Bank of the Republic of Uzbekistan for ${date}: ${pair} soum. This rate was set from ${since}.`,
    }[language],
  };
}

const ROWS = [
  { name: "total", label: "jami", uz: "jami", ru: "всего", en: "total" },
  { name: "women", label: "ayollar", uz: "ayollar", ru: "женщины", en: "women" },
  { name: "men", label: "erkaklar", uz: "erkaklar", ru: "мужчины", en: "men" },
  { name: "urban", label: "shahar aholisi", uz: "shahar aholisi", ru: "городское население", en: "urban population" },
  { name: "rural", label: "qishloq aholisi", uz: "qishloq aholisi", ru: "сельское население", en: "rural population" },
] as const;

/**
 * The population table for the years a text names, or its last three. The table does not name its unit or its day:
 * its figures for 2024 and 2025 are those the committee announced for 1 January, in thousands. The sum of its parts is
 * checked, so a changed table gives nothing instead of a wrong figure.
 */
export function populationPage(body: unknown, text: string, language: Language): ReferencePage | null {
  const rows = isRecord(body) && Array.isArray(body.data) ? body.data.filter(isRecord) : [];
  const labelled = rows.map(row => ({ row, label: Object.entries(row).filter(([key]) => !/^\d{4}$/u.test(key.trim()))
    .map(([, value]) => typeof value === "string" ? value.replace(/\s+/gu, " ").trim().toLowerCase() : "") }));
  // "Women" stands three times: in all, in towns and in villages. The first is the one for the country.
  const found = ROWS.map(({ label }) => labelled.find(entry => entry.label.includes(label))?.row);
  if (found.some(row => !row)) return null;
  const at = (row: Record<string, unknown>, year: string) => typeof row[year] === "string" && /^\d{4,6}(?:\.\d{1,3})?$/u.test(row[year]) ? Number(row[year]) : NaN;
  const [total, women, men, urban, rural] = found as Record<string, unknown>[];
  const years = Object.keys(total).filter(year => /^20\d{2}$/u.test(year)).sort().filter(year => {
    const all = at(total, year);
    return all > 20_000 && all < 80_000 && Math.abs(at(urban, year) + at(rural, year) - all) < 1 && Math.abs(at(women, year) + at(men, year) - all) < 1;
  });
  const named = new Set(dateMentions(text).map(({ year }) => String(year)));
  const shown = [...new Set([...years.filter(year => named.has(year)), ...years.slice(-3)])].sort();
  if (!shown.length) return null;
  const lines = shown.map(year => `${{ uz: `${year}-yil boshida`, ru: `На начало ${year} года`, en: `At the start of ${year}` }[language]}: ` +
    ROWS.map((row, index) => `${row[language]} ${(found[index] as Record<string, unknown>)[year]} ${{ uz: "ming kishi", ru: "тыс. человек", en: "thousand people" }[language]}`).join(", ") + ".");
  return {
    url: POPULATION_URL,
    title: { uz: "Statistika qoʻmitasi: doimiy aholi soni", ru: "Комитет по статистике: численность постоянного населения", en: "Statistics committee: resident population" }[language],
    content: `${{ uz: "Oʻzbekiston doimiy aholisining soni.", ru: "Численность постоянного населения Узбекистана.", en: "Resident population of Uzbekistan." }[language]} ${lines.join(" ")}`,
  };
}

/** The official tables a text is about, read now. Never fails a check. */
export async function requestOfficialPages(request: OfficialRequest): Promise<ReferencePage[]> {
  const { text, language, now = Date.now } = request;
  // Latin or Cyrillic Uzbek: the words are looked for in both, the dates in the text as written.
  const today = tashkentDate(now());
  const both = `${text}\n${cyrillicToLatin1995(text)}`;
  const rate = rateAsked(text, today);
  const people = populationAsked(both);
  if (!rate && !people) return [];
  const [rates, population] = await Promise.all([
    rate ? table(rateUrl(rate.code, rate.date), rate.date < today ? 24 * HOUR : HOUR, body => ratePage(body, rate.code, rate.date, language) !== null, request) : null,
    people ? table(POPULATION_URL, 24 * HOUR, body => populationPage(body, text, language) !== null, request) : null,
  ]);
  return [
    ...(rate ? [ratePage(rates, rate.code, rate.date, language)] : []),
    ...(people ? [populationPage(population, text, language)] : []),
  ].filter(page => page !== null);
}
