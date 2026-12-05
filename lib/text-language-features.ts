/**
 * How the language model reads a text, shared by its build script
 * (scripts/language-model.mjs) and the detector, so the model is trained on
 * text read exactly the way it is later detected.
 */

/** The model tells these four apart; both Uzbek scripts report "uz". */
export const LANGUAGE_CLASSES = ["uz-latin", "uz-cyrillic", "ru", "en"] as const;
export type LanguageClass = (typeof LANGUAGE_CLASSES)[number];

// Apostrophe-like marks people type for the Uzbek o‘/g‘ and the tutuq belgisi.
// Mapped before NFKC, which would otherwise turn ´ into a space and a combining accent.
const APOSTROPHES = /[`´ʹʻʼʽ‘’′]/gu;
const LINKS = /(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+/gu;
const WORD = /\p{L}+(?:'\p{L}+)*/gu;
const LATIN = /\p{Script=Latin}/u;
const CYRILLIC = /\p{Script=Cyrillic}/u;
const LETTER = /\p{L}/u;
const LATIN_WORD = /^[\p{Script=Latin}']+$/u;
const UPPERCASE = /\p{Lu}/u;

export interface LanguageReading {
  /** Lowercased Latin and Cyrillic words the model scores. */
  tokens: string[];
  latinLetters: number;
  cyrillicLetters: number;
  /** Letters of any other script (Arabic, Chinese...). */
  otherLetters: number;
}

export function readForLanguage(text: string): LanguageReading {
  const normalized = text.slice(0, 5_000).replace(APOSTROPHES, "'").normalize("NFKC")
    // Informal Uzbek Latin writes o‘ and g‘ as ó and ǵ.
    .replace(/[óÓ]/gu, letter => (letter === "ó" ? "o'" : "O'"))
    .replace(/[ǵǴ]/gu, letter => (letter === "ǵ" ? "g'" : "G'"))
    // Links carry no language and can outweigh a short claim.
    .replace(LINKS, " ");
  const words = (normalized.match(WORD) ?? []).filter(word => LATIN.test(word) || CYRILLIC.test(word));
  const hasCyrillic = words.some(word => CYRILLIC.test(word));
  // Brand and proper names in Latin letters (Telegram, WhatsApp, iPhone) inside
  // Cyrillic text are names, not the language of the sentence around them.
  const tokens = words
    .filter(word => !(hasCyrillic && LATIN_WORD.test(word) && UPPERCASE.test(word)))
    .map(word => word.toLowerCase());
  let latinLetters = 0;
  let cyrillicLetters = 0;
  for (const token of tokens) {
    for (const character of token) {
      if (LATIN.test(character)) latinLetters += 1;
      else if (CYRILLIC.test(character)) cyrillicLetters += 1;
    }
  }
  let otherLetters = 0;
  for (const character of normalized) {
    if (LETTER.test(character) && !LATIN.test(character) && !CYRILLIC.test(character)) otherLetters += 1;
  }
  return { tokens, latinLetters, cyrillicLetters, otherLetters };
}

/** Character n-grams of each word, with a space marking the word's start and end. */
export function characterNgrams(tokens: readonly string[], maxOrder: number) {
  const grams: string[] = [];
  for (const token of tokens) {
    const characters = [...` ${token} `];
    for (let order = 1; order <= maxOrder; order += 1) {
      for (let start = 0; start + order <= characters.length; start += 1) {
        const gram = characters.slice(start, start + order).join("");
        if (gram !== " ") grams.push(gram);
      }
    }
  }
  return grams;
}
