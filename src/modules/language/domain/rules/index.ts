import type { Lang } from "../uz-script.ts";
import { oppositeWord } from "./negation.ts";
import { numbersNotNamed } from "./numbers.ts";

export type { Lang };

/**
 * What one language adds to the shared check. The validator asks a pack and never asks which language it has, so a rule
 * holds for every language or for none. Dates and written-out figures are read the same way whatever the language
 * (dates.ts, figures.ts), because a claim and its source are often in different ones.
 */
export interface LanguagePack {
  readonly id: Lang;
  /** A claim word and a passage word that differ only by a negation, in the same place. */
  opposite(claim: string, passages: readonly string[]): { claim: string; source: string } | null;
  /** The claim's numbers that the quoted passages and their page do not name. */
  numbersNotNamed(claim: string, passages: string, page: string): { missing: string[]; onlyOnPage: boolean };
}

const pack = (id: Lang): LanguagePack => ({
  id,
  opposite: (claim, passages) => oppositeWord(claim, passages, id),
  numbersNotNamed: (claim, passages, page) => numbersNotNamed(claim, id, passages, page),
});

export const LANGUAGE_PACKS: Readonly<Record<Lang, LanguagePack>> = { uz: pack("uz"), ru: pack("ru"), en: pack("en") };
