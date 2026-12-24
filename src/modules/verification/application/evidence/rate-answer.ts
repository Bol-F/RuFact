// A text that says nothing but "the Central Bank's dollar rate on this day is that" is answered by the bank's own table:
// one number compared with another. No model has to read it, and no search credit is spent. Every word of the text must be
// one this file knows. One word more ("almost", "rose to", a commercial bank's name, "not") and the text goes the usual way.
import { MAX_CORRECTION_LENGTH } from "../../domain/claim-evidence.ts";
import { isSingleShortStatement } from "../../domain/claim-text.ts";
import { RATE_TABLE_MODEL } from "../../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { dateMentions } from "#src/modules/language/domain/rules/dates.ts";
import { extractNumbers } from "#src/modules/language/domain/extractors.ts";
import { cyrillicToLatin1995, normalizeApostrophes } from "#src/modules/language/domain/uz-script.ts";
import { GEMINI_PROMPT_VERSION, type GeminiAssessmentComplete } from "../../infrastructure/gemini-judge.ts";
import type { Circuit } from "../circuit.ts";
import { askRate, CURRENCIES, rateAsked, ratePage, rateProvider, readRate } from "../../infrastructure/official-figures.ts";
import { dayOf, reportTo, type Question } from "./provider.ts";

const BANK = "markaziy bank\\p{L}*|oʻzbekiston(?: respublikasi)?(?:ning)? markaziy bank\\p{L}*|центробанк\\p{L}*|центральн\\p{L}+ банк\\p{L}*|цб(?: руз)?|central bank|cbu|rasmiy|официальн\\p{L}+|official";
const KNOWN = `${BANK}|oʻzbekiston(?:ning|da)?|узбекистан\\p{L}*|uzbekistan(?:'s)?|республик\\p{L}+|respublikasi|republic|valyuta\\p{L}*|курс\\p{L}*|kurs(?:i|ini|ining|iga)?|валют\\p{L}*|exchange|rate|` +
  "bugun(?:gi)?|kecha(?:gi)?|сегодня(?:шний)?|вчера(?:шний)?|today|yesterday|kuni|sana(?:si|sida|sidagi)?|holatiga|" +
  "qilib|deb|etib|belgiladi|belgilandi|belgilangan|boʻldi|edi|teng|tashkil|etdi|uchun|ga|ni|" +
  "установил[аои]?|установлен[аоы]?|составил[аои]?|составляет|равен|был|на|за|в|по|года?|г|" +
  "set|was|is|at|the|of|for|on|per|to|by|its|as|bank|a|an|one|equals?|stood";
const WHOLE_TEXT = new RegExp(`^(?:(?<![\\p{L}])(?:${KNOWN})(?![\\p{L}])|[\\s.,:;=—–()-])*$`, "iu");
const NAMES_BANK = new RegExp(`(?<![\\p{L}])(?:${BANK})(?![\\p{L}])`, "iu");
const CURRENCY = new RegExp(`(?<![\\p{N}.,])(?:1\\s*)?(?:(?:aqsh|ақш|us|u\\.s\\.|американск\\p{L}+|rossiya|россия|российск\\p{L}+|russian)\\s+)?(?:${CURRENCIES.map(([, words]) => words.source).join("|")})(?:\\s+(?:сша|aqsh))?`, "giu");

/** How exact the claimed number is: "12 118" to one, "12 100" to a hundred, "12 118,67" to a hundredth. */
function stepOf(written: string, value: number) {
  const decimals = /[.,](\d{1,2})$/u.exec(written.trim())?.[1];
  if (decimals && !Number.isInteger(value)) return 10 ** -decimals.length;
  return 10 ** (/0*$/u.exec(String(Math.round(value)))?.[0].length ?? 0);
}

export interface RateClaim { code: "USD" | "EUR" | "RUB"; date: string; /** Every way to read the number: "12,118" is twelve thousand or twelve. */ amounts: readonly number[]; step: number; /** The text names a calendar day. */ dated: boolean }

/** The rate a text states, when it states nothing else. */
export function rateClaim(text: string, language: Question["language"], today: string): RateClaim | null {
  const asked = isSingleShortStatement(text) ? rateAsked(text, today) : null;
  if (!asked) return null;
  const amounts = extractNumbers(text, language).filter(number => number.unit === "UZS");
  if (amounts.length !== 1) return null;
  const [amount] = amounts;
  // "Almost" and "more than" belong to the number and say that it is not the rate itself.
  if (amount.relation && amount.relation !== "dative") return null;
  // "1 USD — 12 172" is a dash, "1 USD = -12 172" is a minus.
  if (/[=:]\s*[-−–]\s*$/u.test(text.slice(0, amount.span[0]))) return null;
  const dates = dateMentions(text);
  let rest = "", from = 0;
  for (const [start, end] of [amount.span, ...dates.map(date => [date.start, date.end] as const)].sort((a, b) => a[0] - b[0])) {
    if (start < from) return null;
    rest += `${text.slice(from, start)} `;
    from = end;
  }
  rest = normalizeApostrophes((rest + text.slice(from)).toLowerCase()).replace(CURRENCY, " ");
  const words = language === "uz" ? normalizeApostrophes(cyrillicToLatin1995(rest)) : rest;
  if (!WHOLE_TEXT.test(words) || !NAMES_BANK.test(words)) return null;
  const [value] = amount.values;
  // The number as written, without the money's name after it.
  const written = text.slice(...amount.span).replace(/[^\d.,\s]+.*$/u, "");
  return amount.values.every(reading => reading > 0) ? { ...asked, amounts: amount.values, step: stepOf(written, value), dated: dates.length > 0 } : null;
}

const agrees: Record<AppLocale, (line: string, date: string) => string> = {
  uz: (line, date) => `Markaziy bank jadvalida ${date} sanasi uchun: ${line}. Da’vodagi raqam shu kursga mos keladi.`,
  ru: (line, date) => `В таблице Центрального банка на ${date}: ${line}. Число в утверждении совпадает с этим курсом.`,
  en: (line, date) => `The Central Bank's table for ${date} says: ${line}. The number in the claim matches this rate.`,
};
const differs: Record<AppLocale, (line: string, date: string) => string> = {
  uz: (line, date) => `Markaziy bank jadvalida ${date} sanasi uchun boshqa kurs turibdi: ${line}. Da’vodagi raqam unga to‘g‘ri kelmaydi.`,
  ru: (line, date) => `В таблице Центрального банка на ${date} стоит другой курс: ${line}. Число в утверждении ему не соответствует.`,
  en: (line, date) => `The Central Bank's table for ${date} gives another rate: ${line}. The number in the claim does not match it.`,
};

/**
 * The verdict from the table, or null when the usual check has to decide: the text says more than a rate, the table was
 * not read, the number is close but not equal, or a text without a date differs from today's rate (it may be older).
 */
export async function answerRate(question: Question, locale: AppLocale, circuit?: Circuit): Promise<GeminiAssessmentComplete | null> {
  const { text, language } = question;
  const claim = rateClaim(text, language, dayOf(question));
  if (!claim) return null;
  // A post's own day dates its rate as well as a day named in it.
  const dated = claim.dated || question.postedOn !== undefined;
  if (circuit && !circuit.allows(rateProvider.id)) return null;
  const answer = await askRate(claim.code, claim.date, question);
  reportTo(circuit, rateProvider.id, "failed" in answer ? answer.failed : null, question.signal);
  if ("failed" in answer) return null;
  const table = readRate(answer.page, claim.code, claim.date, language);
  const page = ratePage(answer.page, claim.code, claim.date, language);
  if (!table || !page) return null;
  const rate = table.rate / table.nominal;
  const apart = Math.min(...claim.amounts.map(amount => Math.abs(rate - amount)));
  // "12 118" is what people write for 12 118.67, so a number cut short counts as the same one.
  const same = apart < claim.step && apart * 200 <= rate;
  if (!same && !(dated && apart * 100 > rate)) return null;
  const evidence = [{ sourceId: "source-1", quote: table.line }];
  const quote = text.trim();
  const correction = page.content.split(". ")[0].slice(0, MAX_CORRECTION_LENGTH);
  const explanation = (same ? agrees : differs)[locale](table.line, claim.date);
  return {
    status: "complete", provider: "gemini", model: RATE_TABLE_MODEL, promptVersion: GEMINI_PROMPT_VERSION,
    label: same ? "REAL" : "FAKE", certainty: "high", explanation, warningSigns: [], coverage: "complete",
    claims: [{ id: "claim-1", quote, kind: "FACTUAL", assessment: same ? "SUPPORTED" : "CONTRADICTED", explanation, evidence,
      correction: same ? null : { text: `${correction}.`, evidence }, needsExternalVerification: false }],
    externalSourcesChecked: true, searchQueries: [`cbu.uz ${claim.code} ${claim.date}`],
    sources: [{ id: "source-1", title: page.title, url: page.url }],
  };
}
