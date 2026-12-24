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
// Links with a scheme or www., e-mail addresses, and bare domains followed by a
// path (kun.uz/..., t.me/...). Each part can only start at the beginning of a
// token and splits at fixed characters, so matching stays linear in the text:
// a pattern like \S+@\S+\.\S+ takes seconds on a 5,000-character run of @.
const LINKS = new RegExp([
  String.raw`(?:https?:\/\/|www\.)\S+`,
  String.raw`(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+`,
  String.raw`(?<![\p{L}\p{N}_@.\/-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?<=\.\p{L}{2,})\/\S*`,
].join("|"), "giu");
// Hashtags and @handles are labels, not the language of the post (#tashkent,
// @kun_uz, #O'zbekiston).
const TAGS = /[#@][\p{L}\p{N}_]+(?:'[\p{L}\p{N}_]+)*/gu;
const WORD = /\p{L}+(?:'\p{L}+)*/gu;
const LATIN = /\p{Script=Latin}/u;
const CYRILLIC = /\p{Script=Cyrillic}/u;
const LETTER = /\p{L}/u;
const LATIN_WORD = /^[\p{Script=Latin}']+$/u;
const UPPERCASE = /\p{Lu}/u;
const isCapitalisedLatin = (word: string) => LATIN_WORD.test(word) && UPPERCASE.test(word);
const isLowercaseLatin = (word: string) => LATIN_WORD.test(word) && !UPPERCASE.test(word);
const SENTENCE_END = /[\n.!?]+/u;
// A Cyrillic footer under a Latin headline or post: a call to read on or an
// outlet name ("— Газета.uz", "| Подробнее", "Батафсил ўқинг", "Источник: РИА Новости").
const FOOTER_MARKERS = new Set([
  "подробнее", "подробности", "читать", "читайте", "подписывайтесь", "подпишитесь",
  "батафсил", "ўқинг", "укинг", "обуна",
  "газета", "риа", "тасс", "рбк", "интерфакс", "спутник", "медуза", "ведомости", "коммерсантъ", "известия",
  "курсив", "дарё", "сўзи",
]);
// Other words a footer has. Alone they are labels of a Russian or Uzbek text
// ("iPhone 16 Pro Max — видео", "Янгиликлар: ..."), not a footer.
const FOOTER_WORDS = new Set([
  "на", "в", "по", "и", "наш", "нашем", "нашего", "далее", "полностью", "источник", "ссылка", "ссылке",
  "канал", "канале", "сайт", "сайте", "фото", "видео", "новости", "манба", "хабар", "янгиликлар", "халқ",
  "бўлинг", "булинг", "каналга", "каналимизга", "сайтида", "сайтимизда",
]);

/** Latin words in Cyrillic text that count only when they read as Uzbek. */
export interface UzbekCandidate {
  /** Lowercased Latin words the model reads to decide. */
  context: string[];
  /** The lowercased words scored with `tokens` when `context` reads as Uzbek Latin. */
  words: string[];
}

export interface LanguageReading {
  /** Lowercased Latin and Cyrillic words the model scores. */
  tokens: string[];
  /**
   * Latin parts of a text with Cyrillic words (other than a footer) that are
   * either the text or an insertion, not in `tokens`.
   *
   * In mostly Cyrillic text, a run of Latin words after a Cyrillic word of its
   * sentence is an Uzbek claim inside a Russian frame ("Это правда что
   * pensiyalar 20 foizga oshirildi или фейк?", "Пишут: «Kartalar bloklanadi»")
   * or an inserted brand or app message ("скачал uzum bank, а там пишет error
   * connection refused"). Its first word may be capitalised.
   *
   * In any such text, a sentence that starts with a capitalised Latin word and a
   * lowercase one is a claim ("Maktablar yopiladi, это фейк?") or an
   * auto-capitalised brand ("Kapital bank ишламаяпти"); its context is its Latin
   * words up to the first Cyrillic one. Its lowercase words are in the candidate
   * in mostly Cyrillic text, and when at most three of them are the subject of
   * a sentence that goes on mostly in Cyrillic ("Toshkent metropoliteni
   * ишламаяпти"). Otherwise only its first word is, and the rest are tokens: in
   * a mostly Latin text an English sentence start that does not read as Uzbek
   * is not scored.
   */
  uzbekCandidates: UzbekCandidate[];
  /**
   * Letters of the Latin and Cyrillic words, counting lowercase insertions
   * ("abc абв" stays a mix of scripts) but not ignored names, acronyms and
   * footers ("Click ёпилди", "SMS код", "... Подробнее").
   */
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
    .replace(LINKS, " ")
    .replace(TAGS, " ");
  // The Latin and Cyrillic words of each sentence or line.
  const sentences = normalized.split(SENTENCE_END)
    .map(sentence => (sentence.match(WORD) ?? []).filter(word => LATIN.test(word) || CYRILLIC.test(word)));
  const words = sentences.flat();
  const cyrillic = words.filter(word => CYRILLIC.test(word)).map(word => word.toLowerCase());
  const latinWords = words.filter(word => LATIN_WORD.test(word)).length;
  // Only a footer in Cyrillic under Latin text, however short the text: the
  // Latin part is the text, also a Title Case headline ("... In Tashkent —
  // Газета.uz") or a post in capitals ("DIQQAT! ... Подробнее").
  const cyrillicIsFooter = latinWords > 0 && cyrillic.some(word => FOOTER_MARKERS.has(word))
    && cyrillic.every(word => FOOTER_MARKERS.has(word) || FOOTER_WORDS.has(word));
  // Latin words inside Cyrillic text may be names and insertions rather than the text.
  const mixed = cyrillic.length > 0 && !cyrillicIsFooter;
  const mostlyCyrillic = mixed && cyrillic.length >= latinWords;
  const tokens: string[] = [];
  const uzbekCandidates: UzbekCandidate[] = [];
  let latinLetters = 0;
  let cyrillicLetters = 0;
  const countLetters = (word: string) => {
    for (const character of word) {
      if (LATIN.test(character)) latinLetters += 1;
      else if (CYRILLIC.test(character)) cyrillicLetters += 1;
    }
  };
  for (const sentence of sentences) {
    // A Latin start of a sentence in Cyrillic text, up to its first Cyrillic
    // word: a claim ("Maktablar yopiladi, это фейк?") or an auto-capitalised
    // brand ("Kapital bank ишламаяпти", "1. Chevrolet cobalt").
    const firstCyrillic = sentence.findIndex(word => CYRILLIC.test(word));
    const startEnd = mixed && sentence.length > 1 && isCapitalisedLatin(sentence[0]) && isLowercaseLatin(sentence[1])
      ? (firstCyrillic === -1 ? sentence.length : firstCyrillic)
      : 0;
    const latinStart = sentence.slice(0, startEnd).filter(word => LATIN_WORD.test(word));
    // Its lowercase words stand or fall with its first word in mostly Cyrillic
    // text, and when it is the short subject of a sentence that goes on mostly
    // in Cyrillic, as a brand is ("Toshkent metropoliteni ишламаяпти", "Kapital
    // bank ёпиладими, service unavailable деб ёзяпти"), not an English lead-in
    // to a quote or name ("Huge queues at Корзинка today"). Otherwise they are text.
    const rest = firstCyrillic === -1 ? [] : sentence.slice(firstCyrillic);
    const shortSubject = firstCyrillic !== -1 && latinStart.length <= 3
      && rest.filter(word => CYRILLIC.test(word)).length > rest.filter(word => LATIN_WORD.test(word)).length;
    const startStandsTogether = latinStart.length > 0 && (mostlyCyrillic || shortSubject);
    if (latinStart.length > 0) {
      uzbekCandidates.push({
        context: latinStart.map(word => word.toLowerCase()),
        words: (startStandsTogether ? latinStart.filter((word, index) => index === 0 || !UPPERCASE.test(word)) : [latinStart[0]])
          .map(word => word.toLowerCase()),
      });
    }
    let afterCyrillic = false;
    let run: string[] = [];
    const endRun = () => {
      if (run.length > 0) uzbekCandidates.push({ context: run, words: run });
      run = [];
    };
    sentence.forEach((word, index) => {
      const lowercased = word.toLowerCase();
      if (CYRILLIC.test(word)) {
        endRun();
        afterCyrillic = true;
        // A footer under Latin text is ignored and not counted.
        if (cyrillicIsFooter) return;
      } else if (mixed && LATIN_WORD.test(word)) {
        // Latin words with capitals are names, acronyms and hooks inside
        // Cyrillic text (WhatsApp, Uzum Bank, iPhone 17 Pro Max, BLACK FRIDAY),
        // apart from the start of a Latin sentence and the start of a run of
        // Latin words after Cyrillic (Пишут: «Kartalar bloklanadi»).
        if (UPPERCASE.test(word)) {
          const next = sentence[index + 1];
          if (mostlyCyrillic && afterCyrillic && run.length === 0 && next !== undefined && isLowercaseLatin(next)) {
            run.push(lowercased);
            countLetters(word);
          } else if (index === 0 && startEnd > 0) {
            countLetters(word);
          }
          return;
        }
        if (mostlyCyrillic && afterCyrillic) {
          run.push(lowercased);
          countLetters(word);
          return;
        }
        if (startStandsTogether && index < startEnd) {
          countLetters(word);
          return;
        }
      }
      tokens.push(lowercased);
      countLetters(word);
    });
    endRun();
  }
  let otherLetters = 0;
  for (const character of normalized) {
    if (LETTER.test(character) && !LATIN.test(character) && !CYRILLIC.test(character)) otherLetters += 1;
  }
  return { tokens, uzbekCandidates, latinLetters, cyrillicLetters, otherLetters };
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
