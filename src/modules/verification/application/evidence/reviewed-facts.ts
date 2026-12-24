// Amounts set by law (the minimum wage, the base amount, pensions) that two people have checked against the act itself.
// A claim about one of them gets the act's own words as one more source. The list is versioned with the code, so it
// costs no search and no request. It is empty until two reviewers approve a record.
import { placesIn } from "#src/modules/sources/domain/entities-countries.ts";
import { validateHistory, type FactHistory, type FactVersion } from "#src/modules/sources/domain/facts.ts";
import { dateMentions } from "#src/modules/language/domain/rules/dates.ts";
import { REGISTRY_ENTRIES } from "#src/modules/sources/domain/registry/registry.generated.ts";
import type { RegistryEntry } from "#src/modules/sources/domain/registry/types.ts";
import { strictKey } from "#src/modules/language/domain/uz-script.ts";
import { dayOf, type EvidencePage, type EvidenceProvider, type Question } from "./provider.ts";

const PERIOD: Record<Question["language"], (from: string, to: string | null, checked: string) => string> = {
  uz: (from, to, checked) => to ? `${from} dan ${to} gacha amal qilgan.` : `${from} dan amal qiladi (oxirgi tekshiruv: ${checked}).`,
  ru: (from, to, checked) => to ? `Действовало с ${from} по ${to}.` : `Действует с ${from} (последняя проверка: ${checked}).`,
  en: (from, to, checked) => to ? `In force from ${from} to ${to}.` : `In force from ${from} (last checked on ${checked}).`,
};

/** The one reviewed amount a text is about. Two of them, or another country, is left to the web search. */
function historyFor(text: string, histories: readonly FactHistory[], today: string): FactHistory | null {
  // One key for both Uzbek scripts. An ending may follow the name ("miqdori", "miqdorini"), a letter may not stand before it.
  const words = ` ${strictKey(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const named = histories.filter(({ aliases }) => aliases.some(alias => words.includes(` ${strictKey(alias).replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`)));
  if (named.length !== 1 || [...placesIn(text)].some(place => place !== "UZ")) return null;
  // The reviewers set the day on which the record has to be checked again.
  return named[0].checkedThrough <= today && named[0].expiresAt > today ? named[0] : null;
}

/** The amount in force on the day the text is about, then the one before it: people often repeat the old one. */
function versionsFor(text: string, { versions }: FactHistory, today: string): FactVersion[] {
  // "2000 soʻm" is an amount, not a year.
  const dates = dateMentions(text).filter(date => date.month || !/^\s*(?:so.?m|сўм|сум|uzs)/iu.test(text.slice(date.end)));
  const last = dates.at(-1);
  const two = (part: number) => String(part).padStart(2, "0");
  // "In 2025" may mean any amount of that year, so the last one of it is shown with the one before.
  const asked = !last ? today : `${last.year}-${last.month ? two(last.month) : "12"}-${last.month && last.day ? two(last.day) : "31"}`;
  const at = versions.findLastIndex(({ validFrom }) => validFrom <= asked);
  return [versions[at], versions[at - 1]].filter(Boolean);
}

function pageOf(row: FactVersion, { checkedThrough }: FactHistory, language: Question["language"]): EvidencePage {
  return {
    title: `${row.act.kind} ${row.act.number} (${row.act.signed})`, url: row.sourceUrl,
    content: `${row.quote} ${PERIOD[language](row.validFrom, row.validTo, checkedThrough)}`,
  };
}

/** `entries` is a compiled registry for offline tests. It never comes from a request. */
export function reviewedFactsProvider(histories: readonly FactHistory[], entries: readonly RegistryEntry[] = REGISTRY_ENTRIES): EvidenceProvider {
  const today = (question: Question) => dayOf({ now: question.now });
  return {
    id: "reviewed-fact", role: "act",
    concerns: question => historyFor(question.text, histories, today(question)) !== null,
    find(question) {
      const history = historyFor(question.text, histories, today(question));
      if (!history) return null;
      // Checked again when it is used: a record whose publisher was not reviewed for the day it was checked is a
      // failure, not an answer.
      validateHistory(history, entries);
      const pages = versionsFor(question.text, history, dayOf(question)).map(row => pageOf(row, history, question.language));
      return Promise.resolve(pages.length ? { status: "found", pages } : { status: "nothing" });
    },
  };
}
