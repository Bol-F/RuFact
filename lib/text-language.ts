/**
 * Routes a text to Uzbek (Latin or Cyrillic script), Russian or English for
 * RuFact's checks. It is not a universal language detector.
 *
 * A multinomial naive Bayes model over character n-grams (lib/text-language-model.ts,
 * built by scripts/language-model.mjs from reviewed training texts). Character
 * n-grams catch what word lists miss: Uzbek typed without o‘/g‘ or on a Russian
 * keyboard, inflected forms, loanwords and brand names inside a sentence, and
 * short headlines. tests/text-language.test.mjs measures it on texts it was not
 * trained on.
 */
import { LANGUAGE_MODEL } from "./text-language-model.ts";
import { characterNgrams, readForLanguage } from "./text-language-features.ts";

export type TextLanguage = "uz" | "ru" | "en" | "unknown";

let weights: ReadonlyMap<string, readonly number[]> | null = null;

/** Log-probability of each n-gram in each class, with additive smoothing. Parsed once. */
function ngramWeights() {
  if (weights) return weights;
  const { alpha, classes, table } = LANGUAGE_MODEL;
  const counts = new Map<string, number[]>();
  const totals = classes.map(() => 0);
  for (const line of table.split("\n")) {
    const tab = line.indexOf("\t");
    const row = line.slice(tab + 1).split(",").map(count => (count ? Number(count) : 0));
    row.forEach((count, index) => { totals[index] += count; });
    counts.set(line.slice(0, tab), row);
  }
  const denominators = totals.map(total => Math.log(total + alpha * counts.size));
  const result = new Map<string, readonly number[]>();
  for (const [gram, row] of counts) result.set(gram, row.map((count, index) => Math.log(count + alpha) - denominators[index]));
  weights = result;
  return result;
}

export function detectTextLanguage(text: string): TextLanguage {
  const { tokens, latinLetters, cyrillicLetters, otherLetters } = readForLanguage(text);
  const letters = latinLetters + cyrillicLetters;
  // Do not guess on too little text, on text mostly in another script, or on a
  // short text split between Latin and Cyrillic with no main script.
  if (letters < 3 || letters < otherLetters) return "unknown";
  if (letters < 12 && Math.max(latinLetters, cyrillicLetters) < 0.6 * letters) return "unknown";
  const table = ngramWeights();
  const scores = LANGUAGE_MODEL.classes.map(() => 0);
  let known = 0;
  for (const gram of characterNgrams(tokens, LANGUAGE_MODEL.maxOrder)) {
    const row = table.get(gram);
    if (!row) continue;
    known += 1;
    row.forEach((weight, index) => { scores[index] += weight; });
  }
  if (known === 0) return "unknown";
  const best = LANGUAGE_MODEL.classes[scores.indexOf(Math.max(...scores))];
  return best === "uz-latin" || best === "uz-cyrillic" ? "uz" : best;
}
