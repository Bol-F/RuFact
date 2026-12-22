// Gemini confirmed "... oila joylashmagan alohida joy" from a passage that says "... oila joylashgan alohida joy": one
// "-ma-" turns the sentence into its opposite and the model read past it. Russian and English can lose a "не" or a
// "not" the same way. This finds a claim word and a passage word that differ only by the negation, in the same place
// of the sentence. It only ever takes a confirmation away; it never calls a claim false.
import type { Lang } from "../uz-script.ts";

const equal = (a: string, b: string) => a === b;
const APOSTROPHES = /[’‘ʻʼ`´ʹ′]/gu;
const MIN_STEM = 2;

function wordsOf(text: string): string[] {
  return text.toLowerCase().replace(APOSTROPHES, "'").match(/[\p{L}\p{N}']+/gu) ?? [];
}

/** How a language says no. */
interface Negation {
  /** The words of a text, with a separate "not" joined to the word it negates: "не подписал" is one token. */
  tokens(text: string): string[];
  /** The token with one negation taken out, in every form it may have then. Empty when the token negates nothing. */
  affirmed(token: string): string[];
  /** Words too common to show that two sentences speak about the same place. The next word is looked at instead. */
  weak: ReadonlySet<string>;
  /** Are these one word? Russian changes the ending with the sentence: "премии", "премию". */
  sameWord(a: string, b: string): boolean;
}

/** "joylashmagan" gives "joylashgan". */
const UZBEK: Negation = {
  tokens: wordsOf,
  affirmed(word) {
    const forms: string[] = [];
    for (const negation of ["ma", "ма"]) {
      for (let at = word.indexOf(negation, MIN_STEM); at !== -1; at = word.indexOf(negation, at + 1)) {
        forms.push(word.slice(0, at) + word.slice(at + negation.length));
      }
    }
    return forms;
  },
  weak: new Set(),
  sameWord: equal,
};

// "не только", "не менее" and "не раз" deny nothing.
const RUSSIAN_NOT_DENYING = new Set(["только", "менее", "более", "меньше", "больше", "раз", "исключено", "позднее", "позже", "ранее", "раньше", "считая"]);
const RUSSIAN: Negation = {
  tokens(text) {
    const words = wordsOf(text), tokens: string[] = [];
    for (let at = 0; at < words.length; at += 1) {
      const next = words[at + 1];
      if (words[at] === "не" && next && !RUSSIAN_NOT_DENYING.has(next)) { tokens.push(`не ${next}`); at += 1; } else tokens.push(words[at]);
    }
    return tokens;
  },
  affirmed: token => token.startsWith("не ") ? [token.slice(3)] : [],
  weak: new Set(["и", "а", "но", "в", "во", "на", "с", "со", "к", "по", "о", "об", "от", "до", "из", "за", "у", "что", "как", "это", "он", "она", "они", "его", "ее", "её", "их"]),
  sameWord(a, b) {
    let shared = 0;
    while (shared < a.length && shared < b.length && a[shared] === b[shared]) shared += 1;
    return a === b || (shared >= 5 && Math.max(a.length, b.length) - shared <= 3);
  },
};

const ENGLISH_NOT_DENYING = new Set(["only", "less", "fewer", "more", "later", "earlier", "sooner", "least", "just", "until"]);
const DO = new Set(["do", "does", "did"]);
const AUXILIARIES = new Set([...DO, "is", "are", "was", "were", "has", "have", "had", "will", "would", "can", "could", "should", "may", "might", "must"]);
const CONTRACTED: Record<string, string> = { "won't": "will", "can't": "can", "cannot": "can" };
const IRREGULAR: Record<string, string[]> = {
  become: ["became"], begin: ["began"], break: ["broke"], bring: ["brought"], build: ["built"], buy: ["bought"], choose: ["chose"], come: ["came"],
  do: ["did"], fall: ["fell"], find: ["found"], get: ["got"], give: ["gave"], go: ["went", "goes"], have: ["had", "has"], hold: ["held"], know: ["knew"],
  leave: ["left"], lose: ["lost"], make: ["made"], meet: ["met"], pay: ["paid"], rise: ["rose"], say: ["said"], sell: ["sold"], send: ["sent"],
  speak: ["spoke"], take: ["took"], win: ["won"], write: ["wrote"],
};
/** "did not sign" is the opposite of "signed", and "does not hold" of "holds". */
const spoken = (verb: string) => [verb, `${verb}s`, `${verb}es`, `${verb}d`, `${verb}ed`, `${verb}${verb.at(-1)}ed`,
  ...(verb.endsWith("y") ? [`${verb.slice(0, -1)}ied`, `${verb.slice(0, -1)}ies`] : []), ...(IRREGULAR[verb] ?? [])];
const ENGLISH: Negation = {
  tokens(text) {
    const words = wordsOf(text).flatMap(word => {
      const auxiliary = CONTRACTED[word] ?? (word.endsWith("n't") ? word.slice(0, -3) : null);
      return auxiliary && AUXILIARIES.has(auxiliary) ? [auxiliary, "not"] : [word];
    });
    const tokens: string[] = [];
    for (let at = 0; at < words.length; at += 1) {
      const [word, next, third] = [words[at], words[at + 1], words[at + 2]];
      if (AUXILIARIES.has(word) && next === "not" && third && !ENGLISH_NOT_DENYING.has(third)) {
        if (DO.has(word)) { tokens.push(`${word} not ${third}`); at += 2; } else { tokens.push(`${word} not`); at += 1; }
      } else if (word === "never" && next) { tokens.push(`never ${next}`); at += 1; } else tokens.push(word);
    }
    return tokens;
  },
  affirmed(token) {
    const [first, second, third] = token.split(" ");
    if (first === "never" && second) return [second];
    if (second !== "not") return [];
    return third ? spoken(third) : [first];
  },
  weak: new Set(["a", "an", "the", "of", "in", "on", "at", "to", "by", "for", "and", "or", "but", "that", "which", "who", "it", "he", "she", "they", "its", "his", "her", "their", "with", "as", "from"]),
  sameWord: equal,
};

const NEGATIONS: Record<Lang, Negation> = { uz: UZBEK, ru: RUSSIAN, en: ENGLISH };

/** The nearest word on one side that says something. */
function neighbour(list: readonly string[], at: number, step: 1 | -1, weak: ReadonlySet<string>): string | undefined {
  for (let next = at + step, tries = 0; tries < 3; next += step, tries += 1) if (list[next] === undefined || !weak.has(list[next])) return list[next];
  return undefined;
}

/** Is `word` in `list` with the same word before it or after it? One shared neighbour ties the two places together. */
function inSamePlace(list: readonly string[], word: string, before: string | undefined, after: string | undefined, { weak, sameWord }: Negation): boolean {
  const ties = (mine: string | undefined, theirs: string | undefined) => mine !== undefined && theirs !== undefined && sameWord(mine, theirs);
  for (let at = list.indexOf(word); at !== -1; at = list.indexOf(word, at + 1)) {
    if (ties(before, neighbour(list, at, -1, weak)) || ties(after, neighbour(list, at, 1, weak))) return true;
  }
  return false;
}

function negatedIn(negating: readonly string[], plain: readonly string[], negation: Negation): { negated: string; plain: string } | null {
  const negatingWords = new Set(negating);
  const plainWords = new Set(plain);
  for (let at = 0; at < negating.length; at += 1) {
    const word = negating[at];
    // A text that has the word both ways says something more complex: left to the model.
    if (plainWords.has(word)) continue;
    for (const form of negation.affirmed(word)) {
      if (negatingWords.has(form)) continue;
      if (inSamePlace(plain, form, neighbour(negating, at, -1, negation.weak), neighbour(negating, at, 1, negation.weak), negation)) return { negated: word, plain: form };
    }
  }
  return null;
}

/**
 * The claim's word and the passage's word, when one is the negation of the other in the same place.
 * Null when the passages do not contradict the claim in this way.
 */
export function oppositeWord(claim: string, passages: readonly string[], language: Lang = "uz"): { claim: string; source: string } | null {
  const negation = NEGATIONS[language];
  const said = negation.tokens(claim);
  for (const passage of passages) {
    const found = negation.tokens(passage);
    const denied = negatedIn(said, found, negation);
    if (denied) return { claim: denied.negated, source: denied.plain };
    const stated = negatedIn(found, said, negation);
    if (stated) return { claim: stated.plain, source: stated.negated };
  }
  return null;
}
