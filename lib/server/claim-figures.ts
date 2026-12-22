import { wordsOf } from "./claim-dates.ts";

// "448,978 km²" and "448,9 ming km²" are one figure, written out and written short. Gemini called the first
// false because an official page gives the second, and telling it so in the prompt did not help.
// Read here only as far as needed to tell a rounded figure from a different one: one side must be a whole
// number written out, the other must carry a word for thousands, millions or billions. Two plain numbers
// (years, counts, percentages) are never called the same.

interface Figure { digits: string; decimals: number; scale: number; start: number; end: number }

const SCALES: Record<string, number> = {
  ming: 1e3, "минг": 1e3, thousand: 1e3, "тыс": 1e3, "тысяч": 1e3, "тысяча": 1e3, "тысячи": 1e3,
  million: 1e6, mln: 1e6, "миллион": 1e6, "миллиона": 1e6, "миллионов": 1e6, "млн": 1e6,
  milliard: 1e9, mlrd: 1e9, billion: 1e9, "миллиард": 1e9, "миллиарда": 1e9, "миллиардов": 1e9, "млрд": 1e9,
};
const FIGURE = new RegExp(
  "(?<![\\p{L}\\p{N}.,])(\\d{1,3}(?:[ \\u00a0\\u202f,.]\\d{3}){1,4}|\\d{1,12})(?:[.,](\\d{1,2}))?(?![\\p{N}]|[.,]\\d)" +
  `(?:[ \\u00a0-](${Object.keys(SCALES).sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\p{N}])\\.?)?`, "giu");

export function figuresIn(text: string): Figure[] {
  return [...text.matchAll(FIGURE)].map(match => ({
    digits: match[1].replace(/\D/gu, "") + (match[2] ?? ""),
    decimals: match[2]?.length ?? 0,
    scale: match[3] ? SCALES[match[3].toLowerCase()] : 1,
    start: match.index,
    end: match.index + match[0].length,
  }));
}

const same = (a: Figure, b: Figure) => a.digits === b.digits && a.decimals === b.decimals && a.scale === b.scale;

// "Less than 86.5 thousand" is not made true by 86,512: a figure used as a limit is left to the model.
const LIMITS = new Set([
  "ortiq", "kam", "kamroq", "ko'p", "ko'proq", "oshiq", "qariyb", "ортиқ", "кам", "камроқ", "кўп", "кўпроқ", "ошиқ", "қарийб",
  "более", "менее", "больше", "меньше", "свыше", "почти", "than", "over", "under", "above", "below", "nearly", "almost", "exactly", "aniq", "аниқ", "ровно", "точно",
]);

function wordsOutside(text: string, figures: readonly Figure[]) {
  let rest = "";
  let from = 0;
  for (const figure of figures) { rest += `${text.slice(from, figure.start)} # `; from = figure.end; }
  return wordsOf(rest + text.slice(from));
}

/** Is `short` the figure `full`, rounded or cut to the digits it shows? */
function isShortFormOf(short: Figure, full: Figure): boolean {
  if (short.scale === 1 || full.scale !== 1 || full.decimals !== 0 || short.digits.length < 2) return false;
  const exact = Number(full.digits);
  const step = short.scale / 10 ** short.decimals;
  const shown = Number(short.digits);
  return exact >= 1_000 && Math.abs(exact - shown * step) * 100 <= exact &&
    (Math.floor(exact / step) === shown || Math.round(exact / step) === shown);
}

/**
 * The model called a claim false and offered a replacement. If the replacement is the claim with nothing
 * changed but one figure, written short in one and in full in the other, and a quoted passage states that
 * figure, nothing was contradicted. `confirms` tells whether the source is the exact one: a rounded source
 * agrees with "448,978" but does not prove its last digits.
 */
export function agreeingFigure(claim: string, replacement: string, passages: readonly string[]): { figure: string; confirms: boolean } | null {
  const inClaim = figuresIn(claim);
  const inReplacement = figuresIn(replacement);
  if (!inClaim.length || inClaim.length !== inReplacement.length) return null;
  const changed = inClaim.flatMap((figure, at) => same(figure, inReplacement[at]) ? [] : [at]);
  if (changed.length !== 1) return null;
  const said = inClaim[changed[0]];
  const offered = inReplacement[changed[0]];
  const confirms = isShortFormOf(said, offered);
  if (!confirms && !isShortFormOf(offered, said)) return null;
  // Any other changed or moved word, a dropped "not" included, is a real difference.
  const words = wordsOutside(claim, inClaim);
  if (!words.length || words.join(" ") !== wordsOutside(replacement, inReplacement).join(" ") || words.some(word => LIMITS.has(word))) return null;
  return passages.some(passage => figuresIn(passage).some(figure => same(figure, offered)))
    ? { figure: replacement.slice(offered.start, offered.end).trim(), confirms } : null;
}
