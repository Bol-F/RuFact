// Name in a text -> registry entry. Pure: the caller passes the
// entries.
//
// - Base tier: the loose key of the words (looseKey(strictKey(x))) against aliasKeys; the last word may
//   carry Uzbek suffixes (Markaziy bankning, Toshkentda) through stemCandidates.
// - Acronyms (matchPolicy.caseSensitiveAliases: WHO, ВОЗ, CBU, ЦБ, and ЦБ inside «ЦБ РУз») are part of the
//   base tier, but an acronym word matches only when written in upper case and only on surfaceKey, which
//   transliterates letter by letter. The loose key would merge ЦБ with СБ and SB (a word-initial Ц becomes s)
//   and ЦИК with СИК. After the upper-case letters a lower-case suffix is accepted when stemCandidates knows it
//   (BMTning, IIVga, БМТнинг; not Bmtning). The other words of such an alias use the loose key as usual.
// - Keyboard tier: only when every word of the match is Cyrillic and its sentence has no ў қ ғ ҳ; compared
//   with keyboardAliasKeys. A keyboard match is a candidate: it never resolves attributedTo. Acronyms have no
//   keyboard tier.
// - bare_name_matching: false: only names with a domain or a qualifier (Daryo.uz, «Xabar» gazetasi, Ozodlik
//   radiosi), never the bare word (daryo = river, kun = day).
// - A single lexical match is still a candidate. The per-mention resolver checks
//   jurisdiction, speakers, sub-bodies and historical names before attribution.

import { segmentText } from "#src/modules/language/domain/segment.ts";
import { ENTITY_FORMS } from "../entities-forms.ts";
import { officialMentions } from "../people.ts";
import { resolveMentions } from "../entities.ts";
import type { AliasMatch, AliasTier, EntityCandidate, EntityOptions } from "../entities.ts";
import {
  hasUzbekCyrillicLetters,
  keyboardKey,
  keyedWords,
  looseKey,
  stemCandidates,
  strictKey,
  surfaceKey,
} from "#src/modules/language/domain/uz-script.ts";
import type { KeyedWord } from "#src/modules/language/domain/uz-script.ts";
import type { RegistryEntry } from "./types.ts";

export type { AliasMatch, AliasTier, EntityOptions, EntityRelation } from "../entities.ts";

interface FormWord {
  /** Loose or keyboard key; surfaceKey for an acronym word. */
  readonly key: string;
  /** Written in upper case in the alias: compared on surfaceKey, and only when upper case in the text too. */
  readonly acronym: boolean;
}

interface AliasForm {
  readonly registryId: string;
  readonly former?: boolean;
  readonly words: readonly FormWord[];
  /** Punctuation required between consecutive words ("" for plain spaces, "." in Kun.uz). */
  readonly separators: readonly string[];
}

type FormIndex = Map<string, AliasForm[]>;

interface Indexes {
  /** Base tier, by the key of the first word when it is not an acronym. */
  readonly loose: FormIndex;
  /** Base tier, by the surface key of the first word when it is an acronym. */
  readonly acronym: FormIndex;
  readonly keyboard: FormIndex;
  /** Surface keys of every acronym word, in any position of a form. */
  readonly acronymWords: ReadonlySet<string>;
  /** Longest surface key of an acronym word: bounds the words and upper-case prefixes tried in a text. */
  readonly longestAcronym: number;
}

const KEY_WORD = /[\p{L}\p{M}]+/gu;
const IGNORED_SEPARATOR = /[\s«»"'„“”‘’()ʻʼ]/gu;
const MAX_SEPARATOR_LENGTH = 6;
const LETTER = /\p{L}/u;
const LOWER = /\p{Ll}/u;
const UPPER = /\p{Lu}/u;
const UPPER_START = /^\p{Lu}/u;
const SILENT_LETTER = /[ъьЪЬ]/u;

// Words that make a name more than a bare common word (loose keys of Uzbek, Russian and English forms).
const QUALIFIER_WORDS: ReadonlySet<string> = new Set(
  [
    "gazeta", "gazetasi", "gazetalari", "газета", "газетаси", "газеты", "radio", "radiosi", "радио", "радиоси",
    "agentligi", "агентлиги", "агентство", "agency", "axborot", "ахборот", "news", "новости", "новостей",
    "media", "медиа", "service", "xizmati", "хизмати", "telekanal", "телеканал", "tahririyati", "таҳририяти",
  ].map((word) => looseKey(strictKey(word))),
);
const DOMAIN_WORDS: ReadonlySet<string> = new Set(
  ["uz", "уз", "com", "org", "info", "media", "net", "ru", "kz", "ee"].map((word) => looseKey(strictKey(word))),
);

function requiredPunctuation(separator: string) {
  return separator.replace(IGNORED_SEPARATOR, "");
}

function parseKey(key: string): { words: string[]; separators: string[] } | null {
  const words: string[] = [];
  const separators: string[] = [];
  let lastEnd = -1;
  for (const m of key.matchAll(KEY_WORD)) {
    const start = m.index ?? 0;
    if (lastEnd >= 0) separators.push(requiredPunctuation(key.slice(lastEnd, start)));
    words.push(m[0]);
    lastEnd = start + m[0].length;
  }
  return words.length ? { words, separators } : null;
}

/** A name with a domain (Kun.uz), a path-like part (RFE/RL) or a qualifier word (gazetasi, radiosi). */
export function isQualifiedAliasKey(key: string): boolean {
  const parsed = parseKey(key);
  if (!parsed) return false;
  if (parsed.separators.some((separator) => /[./]/u.test(separator))) return true;
  if (parsed.words.length > 1 && DOMAIN_WORDS.has(parsed.words[parsed.words.length - 1])) return true;
  return parsed.words.some((word) => QUALIFIER_WORDS.has(word));
}

/** A word written as an acronym: at least two letters, none of them lower case (ЦБ, IIV, OʻRQ). */
export function isAcronymWord(word: string): boolean {
  return !LOWER.test(word) && UPPER.test(word) && (word.match(/\p{L}/gu)?.length ?? 0) >= 2;
}

/** The words of a case-sensitive alias: acronym words on surfaceKey, the other words on the loose key. */
function acronymAliasForm(registryId: string, alias: string): AliasForm {
  const keyed = keyedWords(alias, "uz");
  return {
    registryId,
    words: keyed.map((word) =>
      isAcronymWord(word.text) ? { key: surfaceKey(word.text), acronym: true } : { key: word.loose, acronym: false },
    ),
    separators: keyed.slice(1).map((word, k) => requiredPunctuation(alias.slice(keyed[k].end, word.start))),
  };
}

/**
 * One string per case-sensitive alias, as the matcher compares it: acronym words as upper-case surface keys,
 * the other words as loose keys ("TSB ruz" for «ЦБ РУз»). The registry build checks these for collisions
 * between entries.
 */
export function acronymFormKey(alias: string): string {
  const form = acronymAliasForm("", alias);
  return form.words
    .map((word, k) => (k ? form.separators[k - 1] || " " : "") + (word.acronym ? word.key.toUpperCase() : word.key))
    .join("");
}

function addForm(index: FormIndex, form: AliasForm) {
  const first = form.words[0].key;
  const list = index.get(first);
  if (list) list.push(form);
  else index.set(first, [form]);
}

function plainForm(registryId: string, key: string): AliasForm | null {
  const parsed = parseKey(key);
  if (!parsed) return null;
  return { registryId, words: parsed.words.map((word) => ({ key: word, acronym: false })), separators: parsed.separators };
}

function buildIndexes(entries: readonly RegistryEntry[]): Indexes {
  const acronymWords = new Set<string>();
  const indexes: { -readonly [K in keyof Indexes]: Indexes[K] } = {
    loose: new Map(),
    acronym: new Map(),
    keyboard: new Map(),
    acronymWords,
    longestAcronym: 0,
  };
  for (const entry of entries) {
    const allowed = (key: string) => entry.matchPolicy.bareNameMatching || isQualifiedAliasKey(key);
    const looseKeys = new Set(entry.aliasKeys);
    // Registry aliases must have a corresponding collision-checked key.
    const caseSensitive = entry.matchPolicy.caseSensitiveAliases.filter((alias) => looseKeys.has(looseKey(strictKey(alias))));
    // Their loose and keyboard keys leave the plain indexes (acronyms have no keyboard tier). The build guarantees
    // that no plain name of the same entry has the same loose key; one with the same keyboard key would lose its
    // keyboard form (recall only).
    const caseSensitiveLoose = new Set(caseSensitive.map((alias) => looseKey(strictKey(alias))));
    const caseSensitiveKeyboard = new Set(caseSensitive.map((alias) => keyboardKey(strictKey(alias))));
    for (const key of entry.aliasKeys) {
      if (caseSensitiveLoose.has(key) || !allowed(key)) continue;
      const form = plainForm(entry.id, key);
      if (form) addForm(indexes.loose, form);
    }
    for (const key of entry.keyboardAliasKeys) {
      if (caseSensitiveKeyboard.has(key) || !allowed(key)) continue;
      const form = plainForm(entry.id, key);
      if (form) addForm(indexes.keyboard, form);
    }
    const extra = ENTITY_FORMS.get(entry.id);
    for (const source of [extra, extra?.former]) {
      for (const name of source?.names ?? []) {
        const form = plainForm(entry.id, looseKey(strictKey(name)));
        if (form) addForm(indexes.loose, { ...form, former: source === extra?.former });
      }
    }
    for (const alias of [...caseSensitive, ...(extra?.acronyms ?? []), ...(extra?.former?.acronyms ?? [])]) {
      if (!allowed(looseKey(strictKey(alias)))) continue;
      const form = { ...acronymAliasForm(entry.id, alias), former: extra?.former?.acronyms?.includes(alias) };
      if (!form.words.length) continue;
      for (const word of form.words) {
        if (!word.acronym) continue;
        acronymWords.add(word.key);
        indexes.longestAcronym = Math.max(indexes.longestAcronym, word.key.length);
      }
      addForm(form.words[0].acronym ? indexes.acronym : indexes.loose, form);
    }
  }
  return indexes;
}

interface WordKeys {
  readonly key: string;
  readonly stems: readonly string[];
}

function wordKeys(word: KeyedWord, tier: AliasTier): WordKeys {
  const fold = tier === "loose" ? looseKey : keyboardKey;
  const key = tier === "loose" ? word.loose : keyboardKey(word.strict);
  const stems = [...new Set(stemCandidates(word.strict).map(fold))];
  return { key, stems };
}

interface WordSurface {
  /** surfaceKey of the word when it is written as an acronym; null otherwise. */
  readonly whole: string | null;
  /**
   * surfaceKey of every upper-case head of the word that can be an acronym: the whole word, or a prefix whose
   * remainder stemCandidates accepts as a suffix (BMT in BMTning, IIV in IIVga; nothing in Bmtning).
   */
  readonly heads: ReadonlySet<string>;
}

const NO_SURFACE: WordSurface = { whole: null, heads: new Set() };

// A surface key has at least one character for every letter other than ъ and ь: a lower bound on its length.
function surfaceWeight(char: string) {
  return LETTER.test(char) && !SILENT_LETTER.test(char) ? 1 : 0;
}

const CASE_SUFFIX = /^(?:ning|ni|ga|da|dan|dagi)$/u;

function wordSurface(word: KeyedWord, indexes: Indexes): WordSurface {
  if (!UPPER_START.test(word.text)) return NO_SURFACE;
  const longest = indexes.longestAcronym;
  const chars = [...word.text];
  const weight = chars.reduce((sum, char) => sum + surfaceWeight(char), 0);
  const whole = weight <= longest && isAcronymWord(word.text) ? surfaceKey(word.text) : null;
  const heads = new Set<string>(whole === null ? [] : [whole]);
  let stems: ReadonlySet<string> | undefined;
  let head = "";
  let headWeight = 0;
  for (let j = 0; j < chars.length - 1 && !LOWER.test(chars[j]); j += 1) {
    head += chars[j];
    headWeight += surfaceWeight(chars[j]);
    if (headWeight > longest) break;
    if (!isAcronymWord(head)) continue;
    const key = surfaceKey(head);
    if (!indexes.acronymWords.has(key)) continue;
    stems ??= new Set(stemCandidates(word.strict));
    const suffix = strictKey(chars.slice(j + 1).join("")).replace(/^ʼ/u, "");
    // The general stemmer excludes two-letter stems. Only allow short suffixes
    // on known, upper-case forms, without stripping Russian endings globally.
    if (stems.has(strictKey(head)) || CASE_SUFFIX.test(suffix) ||
        (head === "МИД" && /^(?:а|у|ом|е)$/u.test(chars.slice(j + 1).join("")))) heads.add(key);
  }
  return { whole, heads };
}

export type AliasMatcher = (text: string, options?: EntityOptions) => AliasMatch[];

export function createAliasMatcher(entries: readonly RegistryEntry[]): AliasMatcher {
  const indexes = buildIndexes(entries);
  const registry = new Map(entries.map((entry) => [entry.id, entry]));


  return (text: string, options = {}) => {
    const words = keyedWords(text, "uz");
    const sentences = segmentText(text).coarse;
    let uzbekSentences: boolean[] | undefined;
    // Does a sentence overlapping [start, end) contain ў қ ғ ҳ? Flags once per call, then a binary search on the
    // sorted, disjoint sentences (one scan per keyboard candidate would be quadratic on long pages).
    const sentenceHasUzbekLetters = (start: number, end: number) => {
      uzbekSentences ??= sentences.map((sentence) => hasUzbekCyrillicLetters(text.slice(sentence.start, sentence.end)));
      let low = 0;
      let high = sentences.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (sentences[middle].end <= start) low = middle + 1;
        else high = middle;
      }
      for (let k = low; k < sentences.length && sentences[k].start < end; k += 1) if (uzbekSentences[k]) return true;
      return false;
    };
    const cache: Record<AliasTier, (WordKeys | undefined)[]> = { loose: [], keyboard: [] };
    const surfaces: (WordSurface | undefined)[] = [];
    // Per call only (nothing outlives it): texts repeat words, and hostile ones repeat one word.
    const surfaceByText = new Map<string, WordSurface>();
    const keysAt = (tier: AliasTier, i: number) => (cache[tier][i] ??= wordKeys(words[i], tier));
    const surfaceAt = (i: number) => {
      let surface = surfaces[i] ?? surfaceByText.get(words[i].text);
      if (!surface) {
        surface = wordSurface(words[i], indexes);
        surfaceByText.set(words[i].text, surface);
      }
      return (surfaces[i] = surface);
    };

    const wordMatches = (tier: AliasTier, formWord: FormWord, at: number, last: boolean): boolean => {
      if (formWord.acronym) {
        const surface = surfaceAt(at);
        return last ? surface.heads.has(formWord.key) : surface.whole === formWord.key;
      }
      const current = keysAt(tier, at);
      return last ? current.stems.includes(formWord.key) : current.key === formWord.key;
    };

    const formMatches = (tier: AliasTier, form: AliasForm, i: number): boolean => {
      const n = form.words.length;
      if (i + n > words.length) return false;
      for (let k = 0; k < n; k += 1) {
        if (!wordMatches(tier, form.words[k], i + k, k === n - 1)) return false;
        if (k > 0) {
          const separator = text.slice(words[i + k - 1].end, words[i + k].start);
          if (separator.length > MAX_SEPARATOR_LENGTH || /[\n\r\u{2028}\u{2029}]/u.test(separator)) return false;
          if (requiredPunctuation(separator) !== form.separators[k - 1]) return false;
        }
      }
      if (tier === "keyboard") {
        for (let k = 0; k < n; k += 1) if (!words[i + k].cyrillic) return false;
        if (sentenceHasUzbekLetters(words[i].start, words[i + n - 1].end)) return false;
      }
      return true;
    };

    const bestAt = (tier: AliasTier, i: number): { forms: AliasForm[]; length: number } | null => {
      if (tier === "keyboard" && !words[i].cyrillic) return null;
      const index = tier === "loose" ? indexes.loose : indexes.keyboard;
      const current = keysAt(tier, i);
      const pool = new Set<AliasForm>(index.get(current.key) ?? []);
      for (const stem of current.stems) for (const form of index.get(stem) ?? []) if (form.words.length === 1) pool.add(form);
      if (tier === "loose" && indexes.acronym.size) {
        const surface = surfaceAt(i);
        if (surface.whole !== null) for (const form of indexes.acronym.get(surface.whole) ?? []) pool.add(form);
        for (const head of surface.heads) {
          for (const form of indexes.acronym.get(head) ?? []) if (form.words.length === 1) pool.add(form);
        }
      }
      let best: AliasForm[] = [];
      let length = 0;
      for (const form of pool) {
        if (!formMatches(tier, form, i)) continue;
        if (form.words.length > length) {
          best = [form];
          length = form.words.length;
        } else if (form.words.length === length) {
          best.push(form);
        }
      }
      return best.length ? { forms: best, length } : null;
    };

    const matches: EntityCandidate[] = [];
    let i = 0;
    while (i < words.length) {
      const loose = bestAt("loose", i);
      const found = loose ?? bestAt("keyboard", i);
      if (!found) {
        i += 1;
        continue;
      }
      const tier: AliasTier = loose ? "loose" : "keyboard";
      let last = i + found.length - 1;
      const following = words[last + 1];
      if (following && found.forms.some((form) => form.words[found.length - 1].acronym) &&
          text.slice(words[last].end, following.start) === "-" && CASE_SUFFIX.test(following.strict)) last += 1;
      const candidates = [...new Set(found.forms.map((form) => form.registryId))].sort();
      matches.push({ first: i, last, tier, candidates, former: found.forms.some((form) => form.former) });
      i = last + 1;
    }
    const resolved = resolveMentions(text, words, sentences, registry, matches, options);
    for (const {start, end, official} of officialMentions(text, words, registry, options ?? {})) {
      resolved.push({start, end, text:text.slice(start,end), tier:"loose", candidates:[official.position.body],
        registryId:null, jurisdiction:official.jurisdiction, relation:official.relation, ambiguous:false,
        resolvesAttribution:false, personId:official.personId});
    }
    return resolved.sort((a,b)=>a.start-b.start);
  };
}
