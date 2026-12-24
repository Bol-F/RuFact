/**
 * Routes a text to Uzbek (Latin or Cyrillic script), Russian or English for
 * RuFact's checks. It is not a universal language detector.
 *
 * A multinomial naive Bayes model over character n-grams (text-language-model.ts,
 * built by scripts/language-model.mjs from reviewed training texts). Character
 * n-grams catch what word lists miss: Uzbek typed without o‘/g‘ or on a Russian
 * keyboard, inflected forms, loanwords and brand names inside a sentence, and
 * short headlines. tests/unit/language/text-language.test.mjs measures it on texts it was not
 * trained on.
 */
import { LANGUAGE_MODEL } from "./text-language-model.ts";
import { characterNgrams, readForLanguage } from "./text-language-features.ts";

export type TextLanguage = "uz" | "ru" | "en" | "unknown";
type LanguageClass = (typeof LANGUAGE_MODEL.classes)[number];

const CYRILLIC = /\p{Script=Cyrillic}/u;
const LATIN = /\p{Script=Latin}/u;
const CYRILLIC_CLASSES: readonly LanguageClass[] = ["uz-cyrillic", "ru"];
const LATIN_CLASSES: readonly LanguageClass[] = ["uz-latin", "en"];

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

/**
 * The most likely of these classes for these words, or null when the model
 * knows none of their n-grams.
 */
function classify(tokens: readonly string[], among: readonly LanguageClass[] = LANGUAGE_MODEL.classes) {
  const table = ngramWeights();
  const scores = LANGUAGE_MODEL.classes.map(() => 0);
  let known = 0;
  for (const gram of characterNgrams(tokens, LANGUAGE_MODEL.maxOrder)) {
    const row = table.get(gram);
    if (!row) continue;
    known += 1;
    row.forEach((weight, index) => { scores[index] += weight; });
  }
  if (known === 0) return null;
  let best: LanguageClass = among[0];
  for (const candidate of among) {
    if (scores[LANGUAGE_MODEL.classes.indexOf(candidate)] > scores[LANGUAGE_MODEL.classes.indexOf(best)]) best = candidate;
  }
  return best;
}

export function detectTextLanguage(text: string): TextLanguage {
  const { tokens, uzbekCandidates, latinLetters, cyrillicLetters, otherLetters } = readForLanguage(text);
  const letters = latinLetters + cyrillicLetters;
  // Do not guess on too little text, on text mostly in another script, or on a
  // short text split between Latin and Cyrillic with no main script.
  if (letters < 3 || letters < otherLetters) return "unknown";
  if (letters < 12 && Math.max(latinLetters, cyrillicLetters) < 0.6 * letters) return "unknown";
  // Latin words inside Cyrillic text count when they read as Uzbek ("Говорят,
  // что benzin narxi oshdi"), not when they are an inserted English message or
  // a brand ("пишет access denied", "Tashkent city ёпиладими?").
  const scored = [...tokens];
  for (const { context, words } of uzbekCandidates) {
    if (classify(context) === "uz-latin") scored.push(...words);
  }
  const best = classify(scored);
  if (best === null) return "unknown";
  // All the words choose the script. The language within it comes from the
  // words in that script: n-grams of the other script are unseen in its
  // classes, and the smoothing gives unseen n-grams a different weight in each
  // class, which would let "Toshkent metropoliteni ишламаяпти" read as English.
  // A word with letters of both scripts ("rоstmi" with a Cyrillic о) stays in.
  const cyrillicBest = CYRILLIC_CLASSES.includes(best);
  const ownScript = scored.filter(token => (cyrillicBest ? CYRILLIC : LATIN).test(token));
  const language = ownScript.length < scored.length
    ? classify(ownScript, cyrillicBest ? CYRILLIC_CLASSES : LATIN_CLASSES) ?? best
    : best;
  // An Uzbek Cyrillic text around English words of about its length is Uzbek,
  // such as a quoted app or SMS message ("Ҳумо картам ишламаяпти, хабар келди:
  // «Your account has been temporarily blocked»"). A longer English text with
  // an Uzbek Cyrillic part stays English.
  if (language === "en") {
    const cyrillicTokens = tokens.filter(token => CYRILLIC.test(token));
    if (cyrillicTokens.length >= 2 && cyrillicLetters >= 0.8 * latinLetters
      && classify(cyrillicTokens, CYRILLIC_CLASSES) === "uz-cyrillic") return "uz";
  }
  return language === "uz-latin" || language === "uz-cyrillic" ? "uz" : language;
}
