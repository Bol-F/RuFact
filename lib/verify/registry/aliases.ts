// Name in a text -> registry entry (ALGORITHM.md §16.4, key tiers §6.1 item 2). Pure: the caller passes the
// entries.
//
// - Base tier: the loose key of the words (looseKey(strictKey(x))) against aliasKeys; the last word may
//   carry Uzbek suffixes (Markaziy bankning, Toshkentda) through stemCandidates.
// - Keyboard tier: only when every word of the match is Cyrillic and its sentence has no ў қ ғ ҳ; compared
//   with keyboardAliasKeys. A keyboard match is a candidate: it never resolves attributedTo.
// - bare_name_matching: false: only names with a domain or a qualifier (Daryo.uz, «Xabar» gazetasi, Ozodlik
//   radiosi), never the bare word (daryo = river, kun = day).
// - Case-sensitive aliases (acronyms: WHO, ВОЗ, UN, IMF, ADB, CBU, ЦБ) match only in upper case.
// - Several entries on the same words: `ambiguous`, never a guess.

import { segmentSentences } from "../segment.ts";
import type { SentenceSpan } from "../segment";
import { hasUzbekCyrillicLetters, keyboardKey, keyedWords, looseKey, stemCandidates, strictKey } from "../uz-script.ts";
import type { KeyedWord } from "../uz-script";
import type { RegistryEntry } from "./types";

export type AliasTier = "loose" | "keyboard";

export interface AliasMatch {
  /** UTF-16 offsets in the input text. */
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly tier: AliasTier;
  /** null when several entries match the same words. */
  readonly registryId: string | null;
  readonly candidates: readonly string[];
  readonly ambiguous: boolean;
  /** attributedTo may resolve only on the base tier and only when the match is unambiguous. */
  readonly resolvesAttribution: boolean;
}

interface AliasForm {
  readonly registryId: string;
  readonly words: readonly string[];
  /** Punctuation required between consecutive words ("" for plain spaces, "." in Kun.uz). */
  readonly separators: readonly string[];
  readonly caseSensitive: boolean;
}

type FormIndex = Map<string, AliasForm[]>;

const KEY_WORD = /[\p{L}\p{M}]+/gu;
const IGNORED_SEPARATOR = /[\s«»"'„“”‘’()ʻʼ]/gu;
const MAX_SEPARATOR_LENGTH = 6;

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

function addForm(index: FormIndex, form: AliasForm) {
  const first = form.words[0];
  const list = index.get(first);
  if (list) list.push(form);
  else index.set(first, [form]);
}

function buildIndex(entries: readonly RegistryEntry[], tier: AliasTier): FormIndex {
  const index: FormIndex = new Map();
  for (const entry of entries) {
    const fold = (alias: string) => (tier === "loose" ? looseKey(strictKey(alias)) : keyboardKey(strictKey(alias)));
    const caseSensitive = new Set(entry.matchPolicy.caseSensitiveAliases.map(fold));
    const keys = tier === "loose" ? entry.aliasKeys : entry.keyboardAliasKeys;
    for (const key of keys) {
      if (!entry.matchPolicy.bareNameMatching && !isQualifiedAliasKey(key)) continue;
      const parsed = parseKey(key);
      if (!parsed) continue;
      addForm(index, {
        registryId: entry.id,
        words: parsed.words,
        separators: parsed.separators,
        caseSensitive: caseSensitive.has(key),
      });
    }
  }
  return index;
}

interface WordKeys {
  readonly word: KeyedWord;
  readonly key: string;
  readonly stems: readonly string[];
}

function wordKeys(word: KeyedWord, tier: AliasTier): WordKeys {
  const fold = tier === "loose" ? looseKey : keyboardKey;
  const key = tier === "loose" ? word.loose : keyboardKey(word.strict);
  const stems = [...new Set(stemCandidates(word.strict).map(fold))];
  return { word, key, stems };
}

function sentenceHasUzbekLetters(text: string, sentences: readonly SentenceSpan[], start: number, end: number) {
  return sentences.some(
    (sentence) =>
      sentence.start < end && start < sentence.end && hasUzbekCyrillicLetters(text.slice(sentence.start, sentence.end)),
  );
}

export type AliasMatcher = (text: string) => AliasMatch[];

export function createAliasMatcher(entries: readonly RegistryEntry[]): AliasMatcher {
  const indexes: Record<AliasTier, FormIndex> = {
    loose: buildIndex(entries, "loose"),
    keyboard: buildIndex(entries, "keyboard"),
  };

  return (text: string) => {
    const words = keyedWords(text, "uz");
    const sentences = segmentSentences(text);
    const cache: Record<AliasTier, (WordKeys | undefined)[]> = { loose: [], keyboard: [] };
    const keysAt = (tier: AliasTier, i: number) => (cache[tier][i] ??= wordKeys(words[i], tier));

    const formMatches = (tier: AliasTier, form: AliasForm, i: number): boolean => {
      const n = form.words.length;
      if (i + n > words.length) return false;
      for (let k = 0; k < n; k += 1) {
        const current = keysAt(tier, i + k);
        const last = k === n - 1;
        if (last ? !current.stems.includes(form.words[k]) : current.key !== form.words[k]) return false;
        if (k > 0) {
          const separator = text.slice(words[i + k - 1].end, words[i + k].start);
          if (separator.length > MAX_SEPARATOR_LENGTH || /[\n\r\u{2028}\u{2029}]/u.test(separator)) return false;
          if (requiredPunctuation(separator) !== form.separators[k - 1]) return false;
        }
      }
      const start = words[i].start;
      const end = words[i + n - 1].end;
      if (form.caseSensitive) {
        const written = text.slice(start, end);
        if (/\p{Ll}/u.test(written) || !/\p{Lu}/u.test(written)) return false;
      }
      if (tier === "keyboard") {
        for (let k = 0; k < n; k += 1) if (!words[i + k].cyrillic) return false;
        if (sentenceHasUzbekLetters(text, sentences, start, end)) return false;
      }
      return true;
    };

    const bestAt = (tier: AliasTier, i: number): { forms: AliasForm[]; length: number } | null => {
      if (tier === "keyboard" && !words[i].cyrillic) return null;
      const index = indexes[tier];
      const current = keysAt(tier, i);
      const pool = new Set<AliasForm>(index.get(current.key) ?? []);
      for (const stem of current.stems) for (const form of index.get(stem) ?? []) if (form.words.length === 1) pool.add(form);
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

    const matches: AliasMatch[] = [];
    let i = 0;
    while (i < words.length) {
      const loose = bestAt("loose", i);
      const found = loose ?? bestAt("keyboard", i);
      if (!found) {
        i += 1;
        continue;
      }
      const tier: AliasTier = loose ? "loose" : "keyboard";
      const start = words[i].start;
      const end = words[i + found.length - 1].end;
      const candidates = [...new Set(found.forms.map((form) => form.registryId))].sort();
      const ambiguous = candidates.length > 1;
      matches.push({
        start,
        end,
        text: text.slice(start, end),
        tier,
        registryId: ambiguous ? null : candidates[0],
        candidates,
        ambiguous,
        resolvesAttribution: tier === "loose" && !ambiguous,
      });
      i += found.length;
    }
    return matches;
  };
}
