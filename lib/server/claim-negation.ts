// Uzbek only. Gemini confirmed "... oila joylashmagan alohida joy" from a passage that says
// "... oila joylashgan alohida joy": one "-ma-" turns the sentence into its opposite and the model read past it.
// This finds a claim word and a passage word that differ only by that negation, in the same place of the
// sentence. It only ever takes a confirmation away; it never calls a claim false.

const APOSTROPHES = /[’‘ʻʼ`´ʹ′]/gu;
const NEGATIONS = ["ma", "ма"];
const MIN_STEM = 2;

function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(APOSTROPHES, "'").match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** The word with one negation taken out: "joylashmagan" gives "joylashgan". */
function affirmed(word: string): string[] {
  const forms: string[] = [];
  for (const negation of NEGATIONS) {
    for (let at = word.indexOf(negation, MIN_STEM); at !== -1; at = word.indexOf(negation, at + 1)) {
      forms.push(word.slice(0, at) + word.slice(at + negation.length));
    }
  }
  return forms;
}

/** Is `word` in `list` with the same word before it or after it? One shared neighbour ties the two places together. */
function inSamePlace(list: readonly string[], word: string, before: string | undefined, after: string | undefined): boolean {
  for (let at = list.indexOf(word); at !== -1; at = list.indexOf(word, at + 1)) {
    if ((before !== undefined && list[at - 1] === before) || (after !== undefined && list[at + 1] === after)) return true;
  }
  return false;
}

function negatedIn(negating: readonly string[], plain: readonly string[]): { negated: string; plain: string } | null {
  const negatingWords = new Set(negating);
  const plainWords = new Set(plain);
  for (let at = 0; at < negating.length; at += 1) {
    const word = negating[at];
    // A text that has the word both ways says something more complex: left to the model.
    if (plainWords.has(word)) continue;
    for (const form of affirmed(word)) {
      if (negatingWords.has(form)) continue;
      if (inSamePlace(plain, form, negating[at - 1], negating[at + 1])) return { negated: word, plain: form };
    }
  }
  return null;
}

/**
 * The claim's word and the passage's word, when one is the negation of the other in the same place.
 * Null when the passages do not contradict the claim in this way.
 */
export function oppositeWord(claim: string, passages: readonly string[]): { claim: string; source: string } | null {
  const said = wordsOf(claim);
  for (const passage of passages) {
    const found = wordsOf(passage);
    const denied = negatedIn(said, found);
    if (denied) return { claim: denied.negated, source: denied.plain };
    const stated = negatedIn(found, said);
    if (stated) return { claim: stated.plain, source: stated.negated };
  }
  return null;
}
