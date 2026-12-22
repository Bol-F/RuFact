// Is every number of a claim named by the pages it was confirmed from? Read in all three languages on the page's side,
// because an Uzbek claim is often confirmed from a Russian or an English page.
import { extractNumbers, roundingConsistent, type NumberHit } from "../extractors.ts";
import type { Lang } from "../uz-script.ts";
import { dateMentions } from "./dates.ts";

const LANGUAGES: readonly Lang[] = ["uz", "ru", "en"];
/** A rounded figure may differ from the exact one by this share of it. */
const ROUNDING = 0.05;

const SUFFIX = "(?:ta(?:si|sining|dan|ga|lik)?|inchi|nchi|та(?:си|дан|га)?|инчи|нчи)?";
// "4 peacekeepers" is confirmed by "four peacekeepers". Only small whole numbers are written this way.
const IN_WORDS: [number, string][] = [
  [1, `one|first|once|один|одна|одно|одного|одной|перв\\p{L}*|(?:bir|бир)${SUFFIX}`],
  [2, `two|second|twice|both|два|две|двух|двум|двумя|двое|втор\\p{L}*|(?:ikki|икки)${SUFFIX}`],
  [3, `three|third|три|тр[её]х|тр[её]м|тремя|трое|трет\\p{L}*|(?:uch|уч)${SUFFIX}`],
  [4, `four|fourth|четыре|четыр[её]х|четверо|четв[её]рт\\p{L}*|(?:to'rt|тўрт)${SUFFIX}`],
  [5, `five|fifth|пять|пяти|пятеро|пят\\p{L}{2}|(?:besh|беш)${SUFFIX}`],
  [6, `six|sixth|шесть|шести|шестеро|шест\\p{L}{2}|(?:olti|олти)${SUFFIX}`],
  [7, `seven|seventh|семь|семи|семеро|седьм\\p{L}*|(?:yetti|етти)${SUFFIX}`],
  [8, `eight|eighth|восемь|восьми|восьм\\p{L}*|(?:sakkiz|саккиз)${SUFFIX}`],
  [9, `nine|ninth|девять|девяти|девят\\p{L}*|(?:to'qqiz|тўққиз)${SUFFIX}`],
  [10, `ten|tenth|десять|десяти|десят\\p{L}*|(?:o'n|ўн)${SUFFIX}`],
  [11, "eleven|eleventh|одиннадцат\\p{L}*"],
  [12, "twelve|twelfth|двенадцат\\p{L}*"],
];
const WORD_PATTERNS = new Map(IN_WORDS.map(([value, words]) => [value, new RegExp(`(?<![\\p{L}\\p{N}])(?:${words})(?![\\p{L}\\p{N}])`, "iu")]));

/** One value of a source is the claim's value, exactly or as a rounding of a figure large enough to be rounded. */
function sameValue(claimed: number, found: number) {
  if (claimed === found) return true;
  const apart = Math.abs(claimed - found), size = Math.max(Math.abs(claimed), Math.abs(found));
  if (apart > size * ROUNDING || (size < 1_000 && Number.isInteger(claimed) && Number.isInteger(found))) return false;
  return roundingConsistent(claimed, found) || roundingConsistent(found, claimed);
}

function names(claimed: NumberHit, found: readonly NumberHit[], text: string) {
  if (found.some(hit => (!claimed.unit || !hit.unit || hit.unit === claimed.unit) && claimed.values.some(value => hit.values.some(other => sameValue(value, other))))) return true;
  const [value] = claimed.values;
  if (claimed.values.length !== 1 || !Number.isInteger(value) || value < 0 || value > 99) return false;
  // "27.10.2024" and "2-4" hold small numbers that the number reader does not take apart.
  return new RegExp(`(?<!\\p{N})0?${value}(?!\\p{N})`, "u").test(text) || (WORD_PATTERNS.get(value)?.test(text.replace(/[’‘ʻʼ`´]/gu, "'")) ?? false);
}

/** What is counted: "years" of "37 years", "октября" of "27 октября". Its beginning is enough, because endings change. */
const counted = (text: string, hit: NumberHit) => /^[\s-]*(\p{L}{3,})/u.exec(text.slice(hit.span[1]))?.[1].toLowerCase().slice(0, 4) ?? null;
interface Reading { text: string; hits: { hit: NumberHit; of: string | null }[] }
function read(text: string): Reading {
  const hits = LANGUAGES.flatMap(language => extractNumbers(text, language));
  // The reader of one language may not know the unit that another one reads after the same number: "3000 долларов".
  const withUnit = new Set(hits.filter(hit => hit.unit).map(hit => hit.span[0]));
  return { text, hits: hits.filter(hit => hit.unit || !withUnit.has(hit.span[0])).map(hit => ({ hit, of: counted(text, hit) })) };
}

/**
 * The numbers of the claim, as it writes them, that the page does not name. Years are left to the year rule.
 * `passages` are the quoted parts. Where the text counts the same thing as the claim ("37 years", "27 October", an
 * amount in the same currency), only those numbers are compared: the same digits elsewhere are about something else.
 */
export function numbersNotNamed(claim: string, language: Lang, passages: string, page: string): { missing: string[]; onlyOnPage: boolean } {
  const years = dateMentions(claim);
  const isYear = (hit: NumberHit) => years.some(date => hit.span[0] >= date.start && hit.span[1] <= date.end && hit.values.includes(date.year));
  const claimed = extractNumbers(claim, language).filter(hit => !isYear(hit)).map(hit => ({ hit, of: counted(claim, hit) }));
  if (!claimed.length) return { missing: [], onlyOnPage: false };
  /** true or false when the text speaks of the same thing, null when it does not and any mention may count. */
  const said = ({ hit, of }: Reading["hits"][number], { text, hits }: Reading) => {
    const alike = hits.filter(other => (hit.unit ? other.hit.unit === hit.unit : of !== null && other.of === of));
    if (alike.length) return names(hit, alike.map(other => other.hit), "");
    return names(hit, hits.map(other => other.hit), text) ? true : null;
  };
  const quoted = read(passages);
  const inPassage = claimed.map(number => said(number, quoted));
  if (inPassage.every(Boolean)) return { missing: [], onlyOnPage: false };
  const whole = read(page);
  const missing = claimed.filter((number, at) => inPassage[at] === false || (inPassage[at] === null && said(number, whole) !== true));
  return { missing: missing.map(({ hit }) => claim.slice(...hit.span).trim()), onlyOnPage: !missing.length };
}
