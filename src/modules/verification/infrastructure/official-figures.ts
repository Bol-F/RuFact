import { cyrillicToLatin1995 } from "#src/modules/language/domain/uz-script.ts";
import { tashkentDate } from "#src/shared/dates.ts";
import { createAbortScope } from "#src/platform/http/abort-scope.ts";
import { readBoundedText } from "#src/platform/http/bounded-text.ts";
import { dateMentions, monthsIn } from "#src/modules/language/domain/rules/dates.ts";
import { isRequestFault } from "../application/circuit.ts";
import { dayOf, type EvidencePage, type EvidenceProvider, type FailureReason, type Finding, type Question } from "../application/evidence/provider.ts";

/**
 * Two figures that people often quote have an official table that a program can read without a key: the exchange rate
 * (Central Bank) and the resident population (statistics committee). A claim about one of them gets that table as one
 * more source beside the web search. It only adds evidence: the judge decides, except where the text is nothing but the
 * rate itself (`evidence/rate-answer.ts`). A table that could not be read is reported as failed, never as "nothing".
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

export type Currency = "USD" | "EUR" | "RUB";
type Language = Question["language"];

export const CURRENCIES: [Currency, RegExp][] = [
  ["USD", /(?<!\p{L})(?:usd|dollar\p{L}*|доллар\p{L}*)(?!\p{L})|\$/iu],
  ["EUR", /(?<!\p{L})(?:eur|euros?|yevro\p{L}*|evro\p{L}*|евро\p{L}*)(?!\p{L})|€/iu],
  ["RUB", /(?<!\p{L})(?:rub|rubl\p{L}*|roubles?|rubles?|рубл\p{L}*)(?!\p{L})/iu],
];
const NAMES: Record<Language, Record<Currency, string>> = {
  uz: { USD: "AQSH dollari", EUR: "yevro", RUB: "Rossiya rubli" },
  ru: { USD: "доллар США", EUR: "евро", RUB: "российский рубль" },
  en: { USD: "US dollar", EUR: "euro", RUB: "Russian rouble" },
};
const YESTERDAY = /(?<!\p{L})(?:kecha(?:gi)?|кеча(?:ги)?|вчера(?:шний)?|yesterday)(?!\p{L})/iu;
const TOMORROW = /(?<!\p{L})(?:ertaga|эртага|завтра|tomorrow)(?!\p{L})/iu;
const RATE_WORD = /(?<!\p{L})(?:kurs\p{L}*|курс\p{L}*|exchange rates?|official rates?|rate of the|(?:dollar|euro|rou?ble)s? rates?)(?!\p{L})/iu;
const EQUATION = /(?<!\p{N})1 ?(?:\p{L}+ ){1,3}?(?:=|—|–|-) ?\d/u;
const SOM = /(?<!\p{L})(?:so[ʻʼ‘’'`´]?m\p{L}*|сўм\p{L}*|сум\p{L}*|uzs|soums?|sums?)(?!\p{L})/iu;

const UZBEKISTAN = /o[ʻʼ‘’'`´]?zbekiston|ўзбекистон|узбекистан|uzbekistan/iu;
const PEOPLE = /(?<!\p{L})(?:aholi(?:si|sining|ning)?|аҳоли(?:си|сининг|нинг)?|населени[еяю]|population)(?!\p{L})/iu;
const COUNT = /\d[\d .,\u00a0]{0,24}(?:million|mln|milyon|миллион|млн|ming|минг|тыс)|\d{1,3}(?:[ .,\u00a0]\d{3}){2}|\d{7,}/iu;
/** A share, a figure per head, an age, a region or the census is another table. */
const OTHER_COUNT = /ro[ʻʼ‘’'`´]?yxat|рўйхат|перепис|census|jon boshiga|жон бошига|на душу|per capita|umr ko|умр кў|life expectancy|продолжительност|foiz|фоиз|процент|percent|%/iu;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const iso = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

function dayBefore(day: string): [number, number, number] {
  const date = new Date(Date.parse(day) - 24 * HOUR);
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
}

/** Which rate a text is about, or null. A text that names two currencies or two days is left to the web search. */
export function rateAsked(text: string, today: string): { code: Currency; date: string } | null {
  if (!SOM.test(text) || !/\d/u.test(text) || !(RATE_WORD.test(text) || EQUATION.test(text))) return null;
  const codes = CURRENCIES.filter(([, words]) => words.test(text)).map(([code]) => code);
  if (codes.length !== 1) return null;
  const mentioned = dateMentions(text);
  const days = new Set(mentioned.flatMap(({ year, month, day }) => month && day ? [iso(year, month, day)] : []));
  // "In 2024" or "on 5 December" without a year does not say which day's rate is meant.
  if (days.size > 1 || (days.size === 0 && (mentioned.length > 0 || monthsIn(text).length > 0))) return null;
  if (days.size === 0 && TOMORROW.test(text)) return null;
  const date = [...days][0] ?? (YESTERDAY.test(text) ? iso(...dayBefore(today)) : today);
  return date > today || date < "1994-07-01" ? null : { code: codes[0], date };
}

export function populationAsked(text: string) {
  return UZBEKISTAN.test(text) && PEOPLE.test(text) && COUNT.test(text) && !OTHER_COUNT.test(text);
}

/** Each figure as its table gives it, for one table and one day. It holds nothing about who asked or what for. */
const cache = new Map<string, { until: number; page: unknown }>();
/** Visitors who ask for the same table at the same moment wait for one request. */
const reading = new Map<string, Promise<{ body: unknown } | { failed: FailureReason }>>();
/**
 * A rate is answered before a check is counted, so these requests have a ceiling of their own. Without it many visitors
 * asking for many days could make the bank block this site. Past it the text is checked in the usual way.
 */
const READS_A_MINUTE = 30;
let reads: number[] = [];
export const forgetOfficialFigures = () => { cache.clear(); reading.clear(); reads = []; };

/** One request, for everybody who waits for it: it stops after its own time, not when one visitor leaves. */
async function read(url: string, fetchImpl: NonNullable<Question["fetchImpl"]>): Promise<{ body: unknown } | { failed: FailureReason }> {
  const scope = createAbortScope(undefined, TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { method: "GET", cache: "no-store", redirect: "error", signal: scope.signal, headers: { Accept: "application/json" } });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      // "Not found" is about this day, not about the service.
      return { failed: response.status === 429 ? "rate-limited" : isRequestFault(response.status) ? "unreadable" : "unreachable" };
    }
    const text = await readBoundedText(response, { maxBytes: MAX_RESPONSE_BYTES, signal: scope.signal });
    try { return { body: JSON.parse(text) }; } catch { return { failed: "unreadable" }; }
  } catch {
    return { failed: scope.signal.aborted ? "timeout" : "unreachable" };
  } finally {
    scope.cleanup();
  }
}

/** `usable` says whether the answer is a table we can read. Only such an answer is kept: a passing fault is asked again. */
async function table(url: string, keepMs: number, usable: (page: unknown) => boolean,
  { signal, timeoutMs = TIMEOUT_MS, fetchImpl = fetch, now = Date.now }: Question): Promise<{ page: unknown } | { failed: FailureReason }> {
  const known = cache.get(url);
  if (known && known.until > now()) return { page: known.page };
  let request = reading.get(url);
  if (!request) {
    reads = reads.filter(at => at > now() - 60_000);
    if (reads.length >= READS_A_MINUTE) return { failed: "paused" };
    reads.push(now());
    request = read(url, fetchImpl).finally(() => { if (reading.get(url) === request) reading.delete(url); });
    reading.set(url, request);
  }
  const scope = createAbortScope(signal, timeoutMs);
  const left = new Promise<{ failed: FailureReason }>(resolve => {
    const leave = () => resolve({ failed: "timeout" });
    if (scope.signal.aborted) leave(); else scope.signal.addEventListener("abort", leave, { once: true });
  });
  try {
    const answer = await Promise.race([request, left]);
    if ("failed" in answer) return answer;
    if (!usable(answer.body)) return { failed: "unreadable" };
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value as string);
    cache.set(url, { until: now() + keepMs, page: answer.body });
    return { page: answer.body };
  } finally {
    scope.cleanup();
  }
}

export interface OfficialRate { rate: number; nominal: number; since: string; /** The line of the table, as it is shown and quoted. */ line: string }

/** The rate in the Central Bank's archive for a day. Null when the answer is not exactly what the archive is known to give. */
export function readRate(body: unknown, code: Currency, date: string, language: Language): OfficialRate | null {
  const row = Array.isArray(body) && body.length === 1 ? body[0] : null;
  if (!isRecord(row) || row.Ccy !== code || typeof row.Rate !== "string" || !/^\d{1,10}(?:\.\d{1,6})?$/u.test(row.Rate) || Number(row.Rate) <= 0 ||
      typeof row.Nominal !== "string" || !/^[1-9]\d{0,5}$/u.test(row.Nominal) || typeof row.Date !== "string") return null;
  const set = /^(\d\d)\.(\d\d)\.(\d{4})$/u.exec(row.Date);
  const since = set ? `${set[3]}-${set[2]}-${set[1]}` : "";
  // The rate of a day is the last one set by then. A gap of weeks means that the archive answered about something else.
  const gap = Date.parse(date) - Date.parse(since);
  if (!(gap >= 0 && gap <= 14 * 24 * HOUR)) return null;
  return { rate: Number(row.Rate), nominal: Number(row.Nominal), since,
    line: `${row.Nominal} ${NAMES[language][code]} (${code}) = ${row.Rate} ${{ uz: "soʻm", ru: "сум", en: "soum" }[language]}` };
}

export function ratePage(body: unknown, code: Currency, date: string, language: Language): EvidencePage | null {
  const read = readRate(body, code, date, language);
  if (!read) return null;
  const { line, since } = read;
  return {
    url: rateUrl(code, date),
    title: { uz: "Markaziy bank: rasmiy valyuta kursi", ru: "Центральный банк: официальный курс валюты", en: "Central Bank: official exchange rate" }[language],
    content: {
      uz: `Oʻzbekiston Respublikasi Markaziy bankining ${date} sanasidagi rasmiy kursi: ${line}. Bu kurs ${since} sanasidan belgilangan.`,
      ru: `Официальный курс Центрального банка Республики Узбекистан на ${date}: ${line}. Этот курс установлен с ${since}.`,
      en: `Official rate of the Central Bank of the Republic of Uzbekistan for ${date}: ${line}. This rate was set from ${since}.`,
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
export function populationPage(body: unknown, text: string, language: Language): EvidencePage | null {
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

/** The archive's answer for one currency and day. Kept for an hour while the day is still running, for a day afterwards. */
export async function askRate(code: Currency, date: string, question: Question): Promise<{ page: unknown } | { failed: FailureReason }> {
  const today = tashkentDate((question.now ?? Date.now)());
  return table(rateUrl(code, date), date < today ? 24 * HOUR : HOUR, body => readRate(body, code, date, question.language) !== null, question);
}

const finding = (page: EvidencePage | null): Finding => page ? { status: "found", pages: [page] } : { status: "nothing" };

export const rateProvider: EvidenceProvider = {
  id: "cbu-rate", role: "official",
  concerns: question => rateAsked(question.text, dayOf(question)) !== null,
  find(question) {
    const asked = rateAsked(question.text, dayOf(question));
    return asked && askRate(asked.code, asked.date, question).then(answer => "failed" in answer ? { status: "failed", reason: answer.failed }
      : finding(ratePage(answer.page, asked.code, asked.date, question.language)));
  },
};

export const populationProvider: EvidenceProvider = {
  id: "population", role: "official",
  // Latin or Cyrillic Uzbek: the words are looked for in both, the dates in the text as written.
  concerns: ({ text }) => populationAsked(`${text}\n${cyrillicToLatin1995(text)}`),
  find(question) {
    const { text, language } = question;
    if (!populationProvider.concerns?.(question)) return null;
    return table(POPULATION_URL, 24 * HOUR, body => populationPage(body, text, language) !== null, question)
      .then(answer => "failed" in answer ? { status: "failed", reason: answer.failed } : finding(populationPage(answer.page, text, language)));
  },
};

/** The official tables a text can be about. Each decides from the text whether it is asked. */
export const OFFICIAL_PROVIDERS: readonly EvidenceProvider[] = [rateProvider, populationProvider];
