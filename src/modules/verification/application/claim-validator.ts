// The code's own check of one claim the model has judged. The same rules hold for every language; what differs between
// languages comes from the language pack. A rule here only takes a confirmation away, or undoes a "false" that the
// model's own correction shows to be true. Nothing here ever calls a claim false.
import type { GeminiClaim, GeminiClaimAssessment, GeminiClaimEvidence } from "../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { MAX_CLAIM_EVIDENCE } from "../domain/claim-evidence.ts";
import { agreeingDate, neighbouringDate } from "#src/modules/language/domain/rules/dates.ts";
import { agreeingFigure } from "#src/modules/language/domain/rules/figures.ts";
import { deniedByPage } from "#src/modules/language/domain/rules/denial.ts";
import type { LanguagePack } from "#src/modules/language/domain/rules/index.ts";
import type { TavilyEvidence } from "../infrastructure/tavily-search.ts";

// Years 1000-2099 written in digits.
const yearsIn = (text: string) => new Set(text.match(/(?<!\d)(?:1\d{3}|20\d{2})(?!\d)/g) ?? []);
// A source may group digits: "1 500" or "1,500" is the "1500" of a claim.
const ungrouped = (text: string) => text.replace(/(?<=\d)[ \u00a0\u202f.,](?=\d{3}(?!\d))/gu, "");

type Text<Args extends unknown[]> = Record<AppLocale, (...args: Args) => string>;

const yearNotQuoted: Text<[string]> = {
  uz: years => `Keltirilgan manbalarda matndagi yil topilmadi: ${years}. Shuning uchun da’vo tasdiqlanmadi.`,
  ru: years => `В процитированных источниках нет года из текста: ${years}. Поэтому утверждение не подтверждено.`,
  en: years => `The quoted sources do not contain the year from the text: ${years}. So the claim is not confirmed.`,
};

const otherDate: Text<[string, string]> = {
  uz: (claim, source) => `Da’voda «${claim}» deyilgan, keltirilgan manba parchasida esa «${source}». Sana mos kelmaydi, shuning uchun da’vo tasdiqlanmadi.`,
  ru: (claim, source) => `В утверждении сказано «${claim}», а в цитате из источника — «${source}». Даты не совпадают, поэтому утверждение не подтверждено.`,
  en: (claim, source) => `The claim says "${claim}", but the quoted source passage says "${source}". The dates differ, so the claim is not confirmed.`,
};

const numberNotNamed: Text<[string]> = {
  uz: numbers => `Keltirilgan manbalarda matndagi raqam topilmadi: ${numbers}. Shuning uchun da’vo tasdiqlanmadi.`,
  ru: numbers => `В процитированных источниках нет числа из текста: ${numbers}. Поэтому утверждение не подтверждено.`,
  en: numbers => `The quoted sources do not contain the number from the text: ${numbers}. So the claim is not confirmed.`,
};

const oppositeWords: Text<[string, string]> = {
  uz: (claim, source) => `Da’voda «${claim}» deyilgan, keltirilgan manba parchasida esa «${source}». Bu qarama-qarshi ma’no, shuning uchun da’vo tasdiqlanmadi.`,
  ru: (claim, source) => `В утверждении сказано «${claim}», а в цитате из источника — «${source}». Это противоположный смысл, поэтому утверждение не подтверждено.`,
  en: (claim, source) => `The claim says "${claim}", but the quoted source passage says "${source}". That is the opposite meaning, so the claim is not confirmed.`,
};

const calledFalseThere: Record<AppLocale, string> = {
  uz: "Manba bu gapni keltirgan, lekin uning o‘zi buni noto‘g‘ri deb ataydi. Shuning uchun da’vo tasdiqlanmadi.",
  ru: "Источник приводит эти слова, но сам называет их неверными. Поэтому утверждение не подтверждено.",
  en: "The source repeats these words but calls them false itself. So the claim is not confirmed.",
};

const nothingQuoted: Record<AppLocale, string> = {
  uz: "Tekshiruvda manbalardan bu da’voni tasdiqlaydigan yoki rad etadigan aniq parcha keltirilmadi. Shuning uchun da’vo tasdiqlanmadi.",
  ru: "Проверка не привела из источников точной цитаты, которая подтверждает или опровергает это утверждение. Поэтому оно не подтверждено.",
  en: "The check quoted no exact passage from the sources that confirms or refutes this claim. So the claim is not confirmed.",
};

const moreExactDate: Text<[string]> = {
  uz: date => `Manbada aniqroq sana keltirilgan: ${date}. U da’vodagi sanaga mos keladi, shuning uchun da’vo tasdiqlanadi.`,
  ru: date => `Источник называет более точную дату: ${date}. Она согласуется с датой в утверждении, поэтому утверждение подтверждается.`,
  en: date => `The source gives a more exact date: ${date}. It agrees with the date in the claim, so the claim is supported.`,
};

const sameFigure: Text<[string]> = {
  uz: figure => `Manbada aniqroq raqam keltirilgan: ${figure}. Da’vodagi raqam shu raqamning yaxlitlangani, shuning uchun da’vo tasdiqlanadi.`,
  ru: figure => `Источник называет более точное число: ${figure}. В утверждении оно округлено, поэтому утверждение подтверждается.`,
  en: figure => `The source gives a more exact number: ${figure}. The claim rounds it, so the claim is supported.`,
};

const roundedFigure: Text<[string]> = {
  uz: figure => `Manbada bu raqam yaxlitlab berilgan: ${figure}. U da’voga zid emas, lekin aniq raqamni tasdiqlamaydi.`,
  ru: figure => `Источник даёт это число округлённо: ${figure}. Оно не противоречит утверждению, но точное число не подтверждает.`,
  en: figure => `The source gives this number rounded: ${figure}. It does not contradict the claim, but it does not confirm the exact number.`,
};

export interface JudgedClaim {
  quote: string;
  assessment: GeminiClaimAssessment;
  explanation: string;
  /** Passages already found word for word in their sources. */
  passages: GeminiClaimEvidence[];
  correction: GeminiClaim["correction"];
  /** The model gave a verdict and quoted nothing that is in the sources. */
  unquoted: boolean;
}

export interface ValidatedClaim {
  assessment: GeminiClaimAssessment;
  explanation: string;
  evidence: GeminiClaimEvidence[];
  correction: GeminiClaim["correction"];
  /** The confirmation stands, but a detail of it stands on the page and not in the quoted passage. */
  mended: boolean;
  /** A "false" was undone by the model's own correction. */
  reversed: boolean;
  /** The verdict was taken away. */
  downgraded: boolean;
}

/** Title, address and text of the sources these passages were taken from. The address dates a news page, so only the year rule reads it. */
function citedPages(passages: readonly GeminiClaimEvidence[], evidence: TavilyEvidence, address: boolean) {
  const cited = new Set(passages.map(passage => passage.sourceId));
  return evidence.sources.filter(source => cited.has(source.id))
    .map(source => `${source.title} ${address ? `${source.url} ` : ""}${source.content}`).join(" ");
}

type Doubt = { why: "year" | "date" | "number" | "opposite" | "denied"; text: Record<AppLocale, string> };
const say = <Args extends unknown[]>(text: Text<Args>, ...args: Args): Record<AppLocale, string> =>
  ({ uz: text.uz(...args), ru: text.ru(...args), en: text.en(...args) });

/** Why code does not accept this confirmation, or null. `onlyOnPage` when a detail is on the page and not in the passage. */
function doubtAbout(quote: string, cited: readonly GeminiClaimEvidence[], evidence: TavilyEvidence, pack: LanguagePack): { doubt: Doubt | null; onlyOnPage: boolean } {
  const passages = cited.map(passage => passage.quote);
  const words = passages.join(" ");
  // One page that calls the claim false is enough: the model has then read a correction as a confirmation.
  const page = (id: string) => evidence.sources.find(source => source.id === id)?.content ?? "";
  if (cited.some(passage => deniedByPage(quote, passage.quote, page(passage.sourceId)))) return { doubt: { why: "denied", text: calledFalseThere }, onlyOnPage: false };
  // The model has called a claim supported although its year was wrong, so the year must be in the sources it quoted.
  const claimYears = yearsIn(quote);
  const quoted = yearsIn(`${words} ${ungrouped(words)}`);
  const unquotedYears = [...claimYears].filter(year => !quoted.has(year));
  // News names the day and leaves out the year: "27 October", "this year". The year may then stand anywhere in the
  // source the passage came from. A year that source never names still takes the confirmation away, and so does a
  // passage that names another year itself: "on 5 September 2023" says nothing about 2024, whatever the page's date.
  const silent = [...quoted].every(year => claimYears.has(year));
  const pages = unquotedYears.length && silent ? citedPages(cited, evidence, true) : "";
  const named = pages ? yearsIn(`${pages} ${ungrouped(pages)}`) : quoted;
  const missingYears = unquotedYears.filter(year => !named.has(year));
  if (missingYears.length) return { doubt: { why: "year", text: say(yearNotQuoted, missingYears.join(", ")) }, onlyOnPage: false };
  // "1 May" is not confirmed by a passage that says "2 May" of the same year.
  const date = neighbouringDate(quote, passages);
  if (date) return { doubt: { why: "date", text: say(otherDate, date.claim, date.source) }, onlyOnPage: false };
  const numbers = pack.numbersNotNamed(quote, words, citedPages(cited, evidence, false));
  if (numbers.missing.length) return { doubt: { why: "number", text: say(numberNotNamed, numbers.missing.join(", ")) }, onlyOnPage: false };
  // The same for a negation: "joylashmagan" is not confirmed by a passage that says "joylashgan".
  const opposite = pack.opposite(quote, passages);
  if (opposite) return { doubt: { why: "opposite", text: say(oppositeWords, opposite.claim, opposite.source) }, onlyOnPage: false };
  return { doubt: null, onlyOnPage: unquotedYears.length > 0 || numbers.onlyOnPage };
}

export function validateClaim(
  { quote, assessment, explanation, passages, correction, unquoted }: JudgedClaim,
  { evidence, pack, locale }: { evidence: TavilyEvidence; pack: LanguagePack | null; locale: AppLocale },
): ValidatedClaim {
  // Gemini still calls "in April 2023" false when a source says "30 April 2023", although it is told
  // not to. Its own replacement gives it away: the claim again, with only a more exact date. A quoted
  // passage must state that date; then the claim is supported and the replacement is not published.
  const stating = correction
    ? [...correction.evidence, ...passages].filter(passage => agreeingDate(quote, correction.text, [passage.quote]))
    : [];
  const exactDate = correction && stating.length ? agreeingDate(quote, correction.text, [stating[0].quote]) : null;
  const cited = exactDate
    ? [...stating, ...passages].filter((passage, at, all) =>
      all.findIndex(other => other.sourceId === passage.sourceId && other.quote === passage.quote) === at).slice(0, MAX_CLAIM_EVIDENCE)
    : passages;
  // A more exact date quoted for the replacement is a passage of its own, so that claim is not unquoted.
  const bare = unquoted && !exactDate;
  // The same with a figure: "448,978" is not false because the source rounds it to "448.9 thousand".
  const figure = correction && !exactDate && !bare
    ? agreeingFigure(quote, correction.text, passages.map(passage => passage.quote)) : null;
  const judged: GeminiClaimAssessment = exactDate || figure?.confirms ? "SUPPORTED" : bare || figure ? "UNVERIFIED" : assessment;

  const { doubt, onlyOnPage } = pack && judged === "SUPPORTED" ? doubtAbout(quote, cited, evidence, pack) : { doubt: null, onlyOnPage: false };
  return {
    assessment: doubt ? "UNVERIFIED" : judged,
    explanation: doubt ? doubt.text[locale]
      : exactDate ? moreExactDate[locale](exactDate)
      : figure ? (figure.confirms ? sameFigure : roundedFigure)[locale](figure.figure) : bare ? nothingQuoted[locale] : explanation,
    evidence: cited,
    correction: exactDate || figure || bare ? null : correction,
    mended: onlyOnPage,
    reversed: exactDate !== null || figure !== null,
    downgraded: doubt !== null || bare,
  };
}
