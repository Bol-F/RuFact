// Veto signals, never proof of a fact. Spans refer to the input passed to each extractor.
// Adapted from the R3 Uzbek NLP experiments and tested against their full hand-off set.
import { analysisText, type AnalysisText, type Lang } from "./uz-script.ts";

const span = (a: AnalysisText, index: number, length: number) =>
  [a.starts[index], a.ends[index + length - 1]] as const;

// \b is ASCII-only in JavaScript even with the u flag, so it fails next to ö ş ç ğ and Cyrillic.
const L = "(?<!\\p{L})";
const R = "(?!\\p{L})";

// ---------------------------------------------------------------- dates (Uzbek, key form)
const MONTHS: [RegExp, number][] = [
  [/^yanvar/u, 1], [/^fevral/u, 2], [/^mart/u, 3], [/^aprel/u, 4], [/^may/u, 5], [/^iyun/u, 6],
  [/^iyul/u, 7], [/^avgust/u, 8], [/^senty?abr/u, 9], [/^okty?abr/u, 10], [/^noyabr/u, 11], [/^dekabr/u, 12],
];
const MONTH = "(yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|senty?abr|okty?abr|noyabr|dekabr)";
// Possessive -i/-si (1-sentabri), case suffixes; -gacha is -gaça in the key.
const SUF = "(?:i|si)?(?:ning|ni|gaça|ga|dagi|dan|da|gi)?";

export interface DateHit {
  kind: "date" | "year" | "decade" | "relative" | "weekday";
  value: string; // 2026-01-05, --01-05 (no year), 2026, 1990s, P-1D, W1 (ISO weekday)
  relation?: "from" | "until";
  span: readonly [number, number];
}

const YEAR_DAY_MONTH = new RegExp(`(?<!\\d)(\\d{4})(?:-|\\s)?yil(?:ning|da|i)?\\s+(\\d{1,2})(?:-|\\s)?${MONTH}(${SUF})${R}`, "gu");
const DAY_MONTH = new RegExp(`(?<!\\d)(\\d{1,2})(?:-|\\s)?${MONTH}(${SUF})${R}(?:,?\\s*(\\d{4})(?:(?:-|\\s)?yil${SUF})?${R})?`, "gu");
const NUMERIC_DMY = /(?<![\d.])(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d|\.\d)/gu;
const YEAR_ONLY = new RegExp(`(?<![\\d.,])(\\d{4})(-|\\s)?yil(lar)?(${SUF})${R}`, "gu");
const RELATIVE = new RegExp(
  `${L}(bugun|keça|ertaga|indinga)${R}` +
  `|${L}(ötgan|şu|bu|joriy|keyingi|kelasi|kelgusi)\\s+(hafta|oy|yil)(?:i|da|ning)?${R}` +
  `|${L}(\\d{1,4})\\s+(kun|hafta|oy|yil)\\s+(oldin|avval|ilgari)${R}` +
  `|${L}(\\d{1,4})\\s+(kun|hafta|oy|yil)dan\\s+(keyin|söng)${R}`, "gu");
const WEEKDAY = new RegExp(`${L}(duşanba|seşanba|çorşanba|payşanba|juma|şanba|yakşanba)(?:ga|da|dan|ni|gi|lik|si)?${R}`, "gu");
const WEEKDAYS = ["duşanba", "seşanba", "çorşanba", "payşanba", "juma", "şanba", "yakşanba"];
const UNIT: Record<string, string> = { kun: "D", hafta: "W", oy: "M", yil: "Y" };

const monthNumber = (word: string) => MONTHS.find(([re]) => re.test(word))![1];
const pad = (n: number) => String(n).padStart(2, "0");
const relationOf = (suffix: string | undefined): DateHit["relation"] =>
  !suffix ? undefined : /dan$/u.test(suffix) ? "from" : /gaça$/u.test(suffix) ? "until" : undefined;

function validDay(year: string | undefined, month: number, day: number) {
  const date = new Date(Date.UTC(Number(year ?? "2000"), month - 1, day));
  return month >= 1 && month <= 12 && day > 0 && date.getUTCMonth() === month - 1;
}

export function extractUzDates(original: string): DateHit[] {
  const a = analysisText(original, "uz");
  const hits: DateHit[] = [];
  const taken = new Uint8Array(a.text.length + 1); // occupancy mask: O(n) overall, not O(hits^2)
  const add = (i: number, n: number, hit: Omit<DateHit, "span">) => {
    for (let k = i; k < i + n; k += 1) if (taken[k]) return;
    taken.fill(1, i, i + n);
    hits.push({ ...hit, span: span(a, i, n) });
  };
  for (const m of a.text.matchAll(YEAR_DAY_MONTH)) {
    const day = Number(m[2]);
    if (validDay(m[1], monthNumber(m[3]), day)) add(m.index, m[0].length, { kind: "date", value: `${m[1]}-${pad(monthNumber(m[3]))}-${pad(day)}`, relation: relationOf(m[4]) });
  }
  for (const m of a.text.matchAll(DAY_MONTH)) {
    const day = Number(m[1]);
    if (validDay(m[4], monthNumber(m[2]), day)) add(m.index, m[0].length, { kind: "date", value: `${m[4] ?? "-"}-${pad(monthNumber(m[2]))}-${pad(day)}`, relation: relationOf(m[3]) });
  }
  for (const m of a.text.matchAll(NUMERIC_DMY)) {
    const day = Number(m[1]);
    const month = Number(m[2]);
    if (validDay(m[3], month, day)) add(m.index, m[0].length, { kind: "date", value: `${m[3]}-${pad(month)}-${pad(day)}` });
  }
  for (const m of a.text.matchAll(YEAR_ONLY)) {
    const year = Number(m[1]);
    const ordinal = m[2] === "-"; // clause 56: a digit ordinal takes a hyphen (2026-yil)
    const after = a.text.slice(m.index + m[0].length, m.index + m[0].length + 16); // bounded window, not O(n) per match
    if (!ordinal && (year < 1900 || year > 2099 || /^\s+(oldin|avval|ilgari)/u.test(after))) continue; // "1000 yil oldin"
    add(m.index, m[0].length, { kind: m[3] ? "decade" : "year", value: m[3] ? `${m[1]}s` : m[1], relation: relationOf(m[4]) });
  }
  for (const m of a.text.matchAll(RELATIVE)) {
    let value: string;
    if (m[1]) {
      // kecha is also "night": bu kecha (tonight), yarim kecha (midnight), kecha-kunduz (day and night)
      if (m[1] === "keça" && (/(bu|şu|yarim|har|bir|tun)\s+$/u.test(a.text.slice(Math.max(0, m.index - 10), m.index)) || /^[-\s]+kunduz/u.test(a.text.slice(m.index + 4, m.index + 16)))) continue;
      value = ({ bugun: "P0D", keça: "P-1D", ertaga: "P1D", indinga: "P2D" } as Record<string, string>)[m[1]];
    } else if (m[2]) {
      const offset = m[2] === "ötgan" ? -1 : ["şu", "bu", "joriy"].includes(m[2]) ? 0 : 1;
      value = `P${offset}${UNIT[m[3]]}`;
    } else if (m[4]) value = `P-${m[4]}${UNIT[m[5]]}`;
    else value = `P${m[7]}${UNIT[m[8]]}`;
    add(m.index, m[0].length, { kind: "relative", value });
  }
  for (const m of a.text.matchAll(WEEKDAY)) {
    add(m.index, m[0].length, { kind: "weekday", value: `W${WEEKDAYS.indexOf(m[1]) + 1}` });
  }
  return hits.sort((x, y) => x.span[0] - y.span[0]);
}

/** Resolve a relative day offset against a reference instant in Asia/Tashkent (UTC+5, no DST). */
export function resolveRelativeDay(value: string, reference: Date): string | undefined {
  const m = /^P(-?\d+)D$/u.exec(value);
  if (!m || !Number.isFinite(reference.getTime()) || Math.abs(Number(m[1])) > 9999) return undefined;
  const tashkent = new Date(reference.getTime() + 5 * 3600_000);
  tashkent.setUTCDate(tashkent.getUTCDate() + Number(m[1]));
  return tashkent.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- numbers and units
export interface NumberHit {
  values: number[]; // two values = ambiguous separator (13.000 -> 13000 or 13)
  unit?: string;
  relation?: "about" | "atLeast" | "moreThan" | "lessThan" | "upTo" | "by" | "dative";
  span: readonly [number, number];
}

const NUMBER = String.raw`(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)`;
const SCALE = "(ming|минг|тыс\\.?|thousand|mln\\.?|million|млн\\.?|миллион\\p{L}*|mlrd\\.?|milliard|млрд\\.?|миллиард\\p{L}*|billion|bn|trln\\.?|trillion|трлн\\.?)";
const UNITS = "(söm|soums?|som|sums?|сум(?:ов|а|у|ы|ам|ами|ах)?|сўм|uzs|dollars?|доллар\\p{L}*|usd|yevro|evro|евро|euros?|eur|rubl|rou?bles?|рубл\\p{L}*|rub|foiz|фоиз|protsent|процент\\p{L}*|percent|%|\\$|€|₽)";
const APPROX = "(qariyb|taxminan|deyarli|salkam|kamida|около|почти|примерно|порядка|более|свыше|менее|не\\s+менее|about|around|nearly|almost|approximately|over|more\\s+than|less\\s+than|at\\s+least|up\\s+to)";
const SUF_N = "(?:ta)?(?:gaça|ga|dan|da|ni|lik|dir|ning)?";
const NUMBER_RE = new RegExp(
  `(?:${L}(?<approx>${APPROX})\\s+)?` +
  `(?<![\\p{L}\\p{N}.,])(?<sym>[$€₽]\\s?)?(?<num>${NUMBER})(?!\\p{N})` +
  `(?:\\s?(?<scale>${SCALE})(?<s1>${SUF_N})(?!\\p{L}))?` +
  `(?:\\s?(?<unit>${UNITS})(?<s2>${SUF_N})(?!\\p{L}))?` +
  `(?:\\s?-?(?<s3>(?:ta)?(?:gaça|ga|dan|da|ni))(?!\\p{L}))?` +
  `(?:\\s+(?<after>ortiq|köp|ziyod|kam|oşiq)(?!\\p{L}))?`,
  "giu");
// Masked before number extraction: Uzbek phone numbers would otherwise give "90 123" = 90123.
const PHONE_RE = /(?:\+?998[\s-]?\(?\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}|\(\d{2}\)\s?\d{3}-\d{2}-\d{2}|(?<!\d)\d{2}[\s-]\d{3}-\d{2}-\d{2})(?!\d)/gu;
const CHANGE_VERB = /^\s+(oş|kamay|qisqar|kötaril|ös|tuş|arzonla|qimmatla)/u;

const SCALES: [RegExp, number][] = [
  [/^(ming|минг|тыс|thousand)/u, 1e3], [/^(mln|million|млн|миллион)/u, 1e6],
  [/^(mlrd|milliard|млрд|миллиард|billion|bn)/u, 1e9], [/^(trln|trillion|трлн)/u, 1e12],
];

export function parseNumber(raw: string): number[] {
  const s = raw.replace(/[\u00a0\u202f ]/gu, " ");
  if (/^\d{1,3}( \d{3})+(,\d+)?$/u.test(s)) return [Number(s.replace(/ /gu, "").replace(",", "."))];
  const one = /^(\d{1,3})[.,](\d{3})$/u.exec(s);
  if (one) return [Number(one[1] + one[2]), Number(`${one[1]}.${one[2]}`)]; // ambiguous
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/u.test(s)) return [Number(s.replace(/\./gu, "").replace(",", "."))];
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/u.test(s)) return [Number(s.replace(/,/gu, ""))];
  return [Number(s.replace(",", "."))];
}

function canonicalUnit(unit: string | undefined, symbol: string | undefined): string | undefined {
  const x = (symbol?.trim() || unit || "").toLowerCase();
  if (!x) return undefined;
  if (/^(söm|soums?|som|sums?|сум(?:ов|а|у|ы|ам|ами|ах)?|сўм|uzs)$/u.test(x)) return "UZS";
  if (/^(dollar|доллар|usd|\$)/u.test(x)) return "USD";
  if (/^(yevro|evro|евро|eur|€)/u.test(x)) return "EUR";
  if (/^(rou?bl|рубл|rub|₽)/u.test(x)) return "RUB";
  return "%";
}

export function extractNumbers(original: string, lang: Lang = "uz"): NumberHit[] {
  const a = analysisText(original, lang);
  const masked = a.text.replace(PHONE_RE, m => " ".repeat(m.length));
  const hits: NumberHit[] = [];
  for (const m of masked.matchAll(NUMBER_RE)) {
    const g = m.groups!;
    const scale = g.scale ? SCALES.find(([re]) => re.test(g.scale.toLowerCase()))?.[1] ?? 1 : 1;
    const values = parseNumber(g.num).map(v => Math.round(v * scale * 1e6) / 1e6);
    if (values.some(value => !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) continue;
    let relation: NumberHit["relation"];
    const ap = g.approx?.toLowerCase().replace(/\s+/gu, " ");
    if (ap) relation = /^(kamida|не менее|at least)$/u.test(ap) ? "atLeast"
      : /^(более|свыше|over|more than)$/u.test(ap) ? "moreThan"
      : /^(менее|less than)$/u.test(ap) ? "lessThan"
      : ap === "up to" ? "upTo" : "about";
    const suffix = g.s3 || g.s2 || g.s1 || "";
    const rest = masked.slice(m.index + m[0].length, m.index + m[0].length + 24);
    if (/gaça$/u.test(suffix)) relation = "upTo";
    else if (/ga$/u.test(suffix) && !relation) relation = CHANGE_VERB.test(rest) ? "by" : "dative";
    if (/dan$/u.test(suffix) && g.after) relation = g.after === "kam" ? "lessThan" : "moreThan";
    hits.push({ values, unit: canonicalUnit(g.unit, g.sym), relation, span: span(a, m.index, m[0].length) });
  }
  return hits;
}

/** Veto-only comparison: a stated number is consistent with evidence that rounds to it. */
export function roundingConsistent(claimed: number, evidence: number): boolean {
  if (claimed === evidence) return true;
  const digits = String(Math.abs(claimed)).replace(".", "").replace(/^0+/u, "").replace(/0+$/u, "").length || 1;
  const magnitude = Math.floor(Math.log10(Math.abs(claimed) || 1));
  const step = 10 ** (magnitude - digits + 1);
  return Math.abs(evidence - claimed) <= step / 2;
}

// ---------------------------------------------------------------- negation flags (signals only)
export type NegKind = "particle" | "verb" | "concord" | "denial" | "question" | "contrast";
export interface NegationHit { marker: string; kind: NegKind; span: readonly [number, number] }

const NEG_TAIL = "ma(?:di(?:m|ng|k|ngiz|lar)?|ydigan(?:lar|i)?|y(?:di(?:lar)?|man|san|miz|siz|apti|otgan|ap|in)?|gan(?:lar|i|ini|ida|da|dan|lik\\p{L}*)?|sa(?:m|ng|k|ngiz|lar)?|sin(?:lar)?|ng(?:lar)?)";
// 2-letter stems in KEY form: osh- is "oş" after sh -> ş, so "oshmadi" needs it here.
const SHORT_STEMS = "ol|öl|et|de|ye|öt|iç|ur|uç|oç|ek|ez|ot|oş|ös|öç|eş";
const UZ_VERB = new RegExp(`${L}((?:\\p{L}{3,}?|${SHORT_STEMS})${NEG_TAIL})(mi|ku|çi)?${R}`, "gu");
const UZ_MAS = new RegExp(`${L}(\\p{L}{3,}?mas(?:lik\\p{L}*|dan|dir)?)(mi)?${R}`, "gu"); // 3+ letters: not Damas, Hamas
const UZ_VERB_EXCEPTIONS = /^(daromad|ahmad|muhammad|mahmad|samad|hamad)/u; // daromadi = its income
const UZ_PARTICLE = new RegExp(`${L}(emas(?:ligi\\p{L}*|dir|di)?|yöq(?:ligi\\p{L}*|dir)?)(mi)?${R}`, "gu");
const UZ_CONCORD = new RegExp(`${L}heç${R}`, "gu");
const UZ_DENIAL = new RegExp(`${L}(rad\\s+et\\p{L}*|inkor\\s+et\\p{L}*|yolğon\\p{L}*|soxta\\p{L}*|notöğri\\p{L}*|asossiz\\p{L}*|dalilsiz\\p{L}*|uydirma\\p{L}*|feyk\\p{L}*)`, "gu");
const RU_PARTICLE = new RegExp(`${L}(не|нет|нельзя)${R}`, "gu");
const RU_CONCORD = new RegExp(`${L}(ни|никогда|никто|ничего|ничто|нигде|никуда|ничей)${R}`, "gu");
const RU_NOT_NEGATING = /^\s+(только|менее|более|раз|исключено|позднее|позже|ранее)(?!\p{L})/u;
const RU_DENIAL = new RegExp(`${L}(опроверг\\p{L}*|неправд\\p{L}*|ложн\\p{L}*|ложь|фейк\\p{L}*|недостоверн\\p{L}*|отрица\\p{L}*)`, "gu");
const EN_PARTICLE = new RegExp(`${L}(not|never|no|none|nobody|nothing|nowhere|neither|nor|cannot)${R}|n['’]t${R}`, "gu");
const EN_NOT_NEGATING = /^\s+(only|less|more|later|sooner|least|doubt)(?!\p{L})/u;
const EN_DENIAL = new RegExp(`${L}(false|fake|hoax|untrue|misleading|den(?:y|ied|ies)|refut\\p{L}*|debunk\\p{L}*)${R}`, "gu");

export function negationFlags(original: string, lang: Lang): NegationHit[] {
  const a = analysisText(original, lang);
  const out: NegationHit[] = [];
  const scan = (re: RegExp, kind: NegKind, check?: (m: RegExpMatchArray, rest: string) => NegKind | null) => {
    for (const m of a.text.matchAll(re)) {
      const rest = a.text.slice(m.index! + m[0].length, m.index! + m[0].length + 24);
      const k = check ? check(m, rest) : kind;
      if (k) out.push({ marker: m[0], kind: k, span: span(a, m.index!, m[0].length) });
    }
  };
  const questionable = (kind: NegKind) => (m: RegExpMatchArray, rest: string): NegKind | null =>
    m[2] === "mi" ? "question" : kind === "particle" && /^,?\s*balki/u.test(rest) ? "contrast" : kind;
  if (lang === "uz") {
    scan(UZ_PARTICLE, "particle", questionable("particle"));
    scan(UZ_VERB, "verb", (m, rest) => (UZ_VERB_EXCEPTIONS.test(m[1]) ? null : questionable("verb")(m, rest)));
    scan(UZ_MAS, "verb", questionable("verb"));
    scan(UZ_CONCORD, "concord");
    scan(UZ_DENIAL, "denial");
  } else if (lang === "ru") {
    scan(RU_PARTICLE, "particle", (_m, rest) => (RU_NOT_NEGATING.test(rest) ? "contrast" : "particle"));
    scan(RU_CONCORD, "concord");
    scan(RU_DENIAL, "denial");
  } else {
    scan(EN_PARTICLE, "particle", (_m, rest) => (EN_NOT_NEGATING.test(rest) ? "contrast" : "particle"));
    scan(EN_DENIAL, "denial");
  }
  return out.sort((x, y) => x.span[0] - y.span[0]);
}

/**
 * Polarity for the mismatch flag only. It never decides a verdict: a mismatch can only block an
 * automatic SUPPORTED/REFUTED and send the claim to NLI/LLM review.
 */
export function polarity(sentence: string, lang: Lang): "affirmative" | "negated" | "unclear" {
  if (/\?\s*$/u.test(sentence)) return "unclear";
  const hits = negationFlags(sentence, lang);
  if (hits.some(h => h.kind === "question" || h.kind === "denial")) return "unclear";
  const core = hits.filter(h => h.kind === "particle" || h.kind === "verb").length;
  if (core === 0) return hits.some(h => h.kind === "concord") ? "negated" : "affirmative";
  return core === 1 ? "negated" : "unclear"; // two negators may cancel (kelmay qolmadi)
}
