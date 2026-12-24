// Resolve lexical candidates locally. Identity and the eligibility of an
// organization for attribution are separate from its standing as evidence.
import { countryHint } from "./entities-countries.ts";
import type { CountryHint } from "./entities-countries.ts";
import { ENTITY_FORMS } from "./entities-forms.ts";
import { isRegistryDate, isReviewCurrent, validOn } from "./registry/types.ts";
import type { SentenceSpan } from "#src/modules/language/domain/segment.ts";
import type { RegistryEntry } from "./registry/types.ts";
import type { OfficialContext } from "./people.ts";
import type { KeyedWord } from "#src/modules/language/domain/uz-script.ts";

export type AliasTier = "loose" | "keyboard";
export type EntityRelation =
  | "organization" | "foreign" | "ambiguous" | "person" | "spokespersonOf" | "subBodyOf" | "former";

export interface EntityOptions extends OfficialContext {
  /** Trusted document context, never the display language or a model-suggested country. */
  readonly jurisdiction?: string;
  /** Date of the claim (YYYY-MM-DD), if known. */
  readonly asOf?: string;
  /** Current verification day, separate from the date of a historical claim. */
  readonly reviewDate?: string;
}

export interface AliasMatch {
  readonly personId?: string;
  /** UTF-16 offsets in the input text. */
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly tier: AliasTier;
  /** May identify a search hint or a related body. Use resolvesAttribution to select a speaker. */
  readonly registryId: string | null;
  readonly candidates: readonly string[];
  readonly ambiguous: boolean;
  readonly resolvesAttribution: boolean;
  readonly jurisdiction: string | null;
  readonly relation: EntityRelation;
}

export interface EntityCandidate {
  readonly first: number;
  readonly last: number;
  readonly tier: AliasTier;
  readonly candidates: readonly string[];
  readonly former: boolean;
}

const UZ = /^UZ(?:-[A-Z]{2})?$/u;
const LOCAL_ACRONYM = /^(?:ssv|iiv|fvv|tiv|cbu|uty|oty|miit|vmq|uzstat|uzjeldor|uzgidromet|ozgidromet|uzhydromet)(?:ga|ning|ni|da|dan|dagi)?$/u;
const NON_STATE = /(?:^| )(?:bank|klub|club|company|kompaniya|federatsiya|federation|universitet|university|talabalar|rim|football|futbol)(?:i|si|ning|s)?$/u;
const SPEAKER_BEFORE = /(?:^| )(?:press (?:sekretar\w*|slujb\w*|secretary|office)|spokes(?:person|man|woman))(?: (?:of|for|the|uzbek|uzbekistan|uzbekistana))*$/u;
const SPEAKER_AFTER = /^(?:matbuot (?:kotib|xizmat)|press (?:sekretar|slujb|secretary|office)|spokes(?:person|man|woman)|axborot xizmati)/u;
const PERSON = /^(?:rais(?:i|ining)?|orinbosar\w*|maslahatchi\w*|rahbar\w*|vakil\w*|predsedatel\w*|direktor\w*|chair(?:man|person)?|deputy)(?: |$)/u;
const SUB_BODY = /^(?:\w+dagi )?(?:huzuridagi|qoshidagi|maktab\w*|boshqarma\w*|akademiya\w*|administratsiy\w*|vakolatxona\w*|administration|academy|filial\w*)(?: |$)/u;

/** A legacy spelling alone must never assign a statement to a modern successor. */
function predecessor(entry: RegistryEntry, registry: ReadonlyMap<string, RegistryEntry>, options: EntityOptions) {
  const { asOf: date, reviewDate } = options;
  const form = ENTITY_FORMS.get(entry.id)?.former;
  if (!isRegistryDate(date) || !reviewDate || !form || (form.from && date < form.from) ||
      (form.through && date > form.through) || (entry.validFrom && entry.validFrom <= date)) return null;
  const eligible = entry.predecessors.map((id) => registry.get(id)).filter((earlier) =>
    earlier && earlier.jurisdiction === entry.jurisdiction && isReviewCurrent(earlier, reviewDate) &&
    earlier.validTo && validOn(earlier, date),
  );
  return eligible.length === 1 ? eligible[0] : null;
}

/** The local word window can cut across a hyphen, never through a clause boundary. */
function neighbors(text: string, words: KeyedWord[], sentenceOf: number[], index: number, step: 1 | -1) {
  const result: number[] = [];
  for (let i = index + step; words[i] && result.length < 5; i += step) {
    const left = Math.min(i, i - step);
    if (sentenceOf[i] !== sentenceOf[index] || /[,;:!?…\r\n]|[.](?:\s|$)/u.test(text.slice(words[left].end, words[left + 1].start))) break;
    result.push(i);
  }
  return result;
}

function roleFor(head: string, before: string, after: string): EntityRelation | null {
  if (SPEAKER_BEFORE.test(before) || SPEAKER_AFTER.test(after)) return "spokespersonOf";
  if (SUB_BODY.test(after) || /(?:^| )(?:administratsiya|administration|akademiya)(?: of)?(?: the)?$/u.test(before)) {
    return "subBodyOf";
  }
  if (/mirziyo|^(?:bosh (?:vazir|prokuror)|prime minister|premer ministr)/u.test(head) ||
      PERSON.test(after) || /(?:^| )(?:predsedatel|chairman|chairperson|deputy)(?: of)?(?: the)?$/u.test(before)) {
    return "person";
  }
  if (/(?:^| )(?:former|sobiq|birinchi|bivshiy)$/u.test(before)) return "former";
  return null;
}

// Look inside a full name, then at its own modifiers. "AQSH prezidenti
// Oʻzbekistonga ..." has the US as a modifier and Uzbekistan as a destination.
function qualifierFor(
  first: number, last: number, left: number[], right: number[], words: KeyedWord[], hints: (CountryHint | null)[],
) {
  for (let i = first; i <= last; i++) {
    if (hints[i]?.pre || hints[i]?.post) return hints[i]?.code;
  }
  for (const i of left) {
    if (hints[i]?.pre) return hints[i]?.code;
    if (!/^(?:respublika(?:si|sining)?|federatsiyasi|federal|milliy|national|the)$/u.test(words[i].loose)) break;
  }
  for (const i of right) {
    if (hints[i]?.post || (words[right[0]].loose === "of" && hints[i]?.pre)) return hints[i]?.code;
    if (!/^(?:of|the|republic|respubliki|federatsii)$/u.test(words[i].loose)) break;
  }
}

// A nearby unrecognized proper name can denote an unlisted jurisdiction or a
// non-state institution. Never let a location elsewhere overrule that uncertainty.
function uncertainModifier(words: KeyedWord[], left: number[], right: number[], hints: (CountryHint | null)[]) {
  const previous = words[left[0]];
  const next = words[right[0]];
  if (previous && !hints[left[0]] && /^\p{Lu}/u.test(previous.text) &&
      !/^(?:bugun|kecha|ertaga|the|today|segodnya)$/u.test(previous.loose)) return true;
  return !!next && (next.loose === "of" ||
    (next.cyrillic && /^\p{Lu}/u.test(next.text) && /(?:ии|а|ы|стана)$/iu.test(next.text)));
}

export function resolveMentions(
  text: string, words: KeyedWord[], sentences: readonly SentenceSpan[], registry: ReadonlyMap<string, RegistryEntry>,
  mentions: EntityCandidate[], options: EntityOptions,
): AliasMatch[] {
  if (!mentions.length) return [];
  const hints = words.map(countryHint);
  const countries = new Set(hints.flatMap((hint) => hint ? [hint.code] : []));
  const documentUz = options.jurisdiction
    ? UZ.test(options.jurisdiction)
    : countries.size === 1 && countries.has("UZ");
  const foreignSentences = new Set<number>();
  let sentence = 0;
  const sentenceOf = words.map((word, i) => {
    while (sentence < sentences.length && word.start >= sentences[sentence].end) sentence++;
    if (hints[i] && hints[i]?.code !== "UZ") foreignSentences.add(sentence);
    return sentence;
  });
  const result: AliasMatch[] = [];
  for (const { first, last, tier, candidates, former } of mentions) {
    const { start } = words[first];
    const { end } = words[last];
    const span = { start, end, text: text.slice(start, end), tier };
    const entry = candidates.length === 1 ? registry.get(candidates[0]) : undefined;
    if (!entry) {
      result.push({ ...span, candidates, registryId: null, jurisdiction: null, relation: "ambiguous", ambiguous: true, resolvesAttribution: false });
      continue;
    }

    const left = neighbors(text, words, sentenceOf, first, -1);
    const right = neighbors(text, words, sentenceOf, last, 1);
    const before = left.map((i) => words[i].loose).reverse().join(" ");
    const after = right.map((i) => words[i].loose).join(" ");
    const head = words.slice(first, last + 1).map((word) => word.loose).join(" ");
    const prefix = text.slice(Math.max(0, start - 32), start);
    // Suppress non-institution readings, even inside Uzbek documents.
    if (/^mb(?:ga|ni|ning|da|dan)?$/u.test(head) && /\d\s*$/u.test(prefix)) continue;
    if (head === "msk" && (/\d{1,2}:\d{2}\s*(?:по\s*)?$/iu.test(prefix) || /^\s*\d{1,2}:\d{2}/u.test(text.slice(end, end + 16)))) continue;
    if (head === "sb" && /(?:^| )rinok$/u.test(before)) continue;
    if (head === "who" && /^(?:will|would|should|can|did|does|has|is|are) /u.test(after)) continue;
    if (head === "mirziyoyeva" && (!words[first].cyrillic || /(?:^| )(?:ziroat|saida)$/u.test(before))) continue;
    if (["uz.president", "uz.gov", "uz.senate"].includes(entry.id) &&
        (NON_STATE.test(before) || /^(?:futbolnogo|kluba|kompanii|federatsii|of (?:the )?(?:company|bank|club))/u.test(after))) continue;

    const domestic = UZ.test(entry.jurisdiction) && !["media", "state_media", "fact_checker"].includes(entry.kind);
    const qualifier = domestic ? qualifierFor(first, last, left, right, words, hints) : undefined;
    if (qualifier && qualifier !== "UZ") {
      result.push({ ...span, candidates: [], registryId: null, jurisdiction: qualifier, relation: "foreign", ambiguous: false, resolvesAttribution: false });
      continue;
    }
    const opensQuote = /^\s*[:—-]?\s*[«“"]/u.test(text.slice(end, end + 8));
    const role = roleFor(head, before, opensQuote ? "" : after);
    const mayInfer = !foreignSentences.has(sentenceOf[first]) && !uncertainModifier(words, left, right, hints);
    const distinctive = entry.kind === "hokimiyat" || entry.jurisdiction.startsWith("UZ-") ||
      LOCAL_ACRONYM.test(words[first].loose) || /^(?:stat uz|toshkent metro|oliy majlis )/u.test(head);
    const local = !domestic || qualifier === "UZ" || (mayInfer &&
      (distinctive || (documentUz && !/^mb(?: |$|ning|ga|da|ni)/u.test(head))));

    const past = former ? predecessor(entry, registry, options) : null;
    const dated = options.asOf === undefined || validOn(entry, options.asOf);
    const record = former ? past : dated ? entry : null;
    const relation = role ?? (former || !dated ? "former" : !local ? "ambiguous" : "organization");
    result.push({
      ...span, candidates: past ? [past.id] : candidates, registryId: record?.id ?? null,
      jurisdiction: local ? entry.jurisdiction : null, relation, ambiguous: !local || !record,
      resolvesAttribution: tier === "loose" && local && !!record && !role,
    });
  }
  return result;
}
