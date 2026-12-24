import { extractNumbers, polarity } from "#src/modules/language/domain/extractors.ts";
import { assessSource, isReviewCurrent } from "./authority.ts";
import { REGISTRY_ENTRIES } from "./registry/registry.generated.ts";
import type { RegistryEntry } from "./registry/types.ts";
import { calendarDate } from "#src/shared/dates.ts";
import { prepareText } from "#src/modules/language/domain/text-prep.ts";

export interface FactVersion {
  value: number;
  unit: string;
  validFrom: string;
  validTo: string | null;
  act: { kind: string; number: string; signed: string; inForce: string };
  provision: string;
  quote: string;
  sourceUrl: string;
  retrievedAt: string;
  publisher: string;
}

export interface FactHistory {
  id: string;
  topic: string;
  // Names of the amount as people write them. A text is about this record when it contains one of them.
  aliases: string[];
  jurisdiction: string;
  reviewedBy: string[];
  checkedThrough: string;
  expiresAt: string;
  versions: FactVersion[];
}

// The same publisher, subject, period and channel rules apply to a human-reviewed
// provision as to a live decision. A source approved only for speech cannot set a tariff.
// lexExtractEnabled guards text that a machine reads on lex.uz. Two people read this quotation, so the flag does not
// apply, but the archive itself still needs its own current two-person review on the reference date.
function provisionAuthority(history: FactHistory, row: FactVersion, referenceDate: string, claimDate: string,
  entries: readonly RegistryEntry[]) {
  const publisher = entries.find(entry => entry.id === row.publisher);
  const authority = assessSource(row.sourceUrl, {
    jurisdiction: history.jurisdiction, topic: history.topic, attributedTo: row.publisher,
    claimType: "official_decision", route: "facts", referenceDate, claimDate,
  }, { entries, lexExtractEnabled: !!publisher && isReviewCurrent(publisher, referenceDate) });
  return authority.standing === "primary" && authority.registryId === row.publisher ? authority : null;
}

/** `entries` is a trusted, compiled registry for offline checks. It never comes from a request. */
export function validateHistory(history: FactHistory, entries: readonly RegistryEntry[] = REGISTRY_ENTRIES) {
  if (!history.id.trim() || !history.topic.trim() || !history.jurisdiction.trim() ||
      !history.aliases.length || history.aliases.some(a => a.trim().length < 3) ||
      !history.versions.length || !calendarDate(history.checkedThrough) ||
      !calendarDate(history.expiresAt) || history.expiresAt <= history.checkedThrough ||
      new Set(history.reviewedBy.map(name => name.trim().toLowerCase()).filter(Boolean)).size < 2) {
    throw new Error("Incomplete fact review");
  }
  let previous: FactVersion | undefined;
  for (const row of history.versions) {
    if (!calendarDate(row.validFrom) || (row.validTo !== null && (!calendarDate(row.validTo) || row.validTo < row.validFrom)) ||
        !calendarDate(row.act.signed) || !calendarDate(row.act.inForce) || !calendarDate(row.retrievedAt) ||
        row.act.signed > row.act.inForce || row.act.inForce > row.validFrom || row.act.signed > row.retrievedAt ||
        row.retrievedAt > history.checkedThrough || !row.provision.trim() || !row.act.number.trim() || !row.act.kind.trim()) {
      throw new Error("Invalid provision dates or provenance");
    }
    if (previous && (!previous.validTo || Date.parse(row.validFrom) - Date.parse(previous.validTo) !== 86_400_000 ||
        row.unit !== previous.unit)) throw new Error("Fact history has a gap, overlap or unit change");
    const url = new URL(row.sourceUrl);
    if (history.jurisdiction !== "UZ" || url.pathname === "/") throw new Error("Expected a specific Uzbek provision");
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !provisionAuthority(history, row, history.checkedThrough, row.validFrom, entries)) {
      throw new Error("Unknown or unreviewed publisher");
    }
    // Reviewed provisions must isolate one affirmative amount. Matching a numeral
    // somewhere in a denial or a before/after comparison cannot establish its role.
    const amounts = extractNumbers(row.quote).filter(n => n.unit);
    const amount = amounts[0];
    if (!Number.isFinite(row.value) || !row.unit.trim() || row.quote.length > 5000 ||
        prepareText(row.quote).text !== row.quote || amounts.length !== 1 || amount.unit !== row.unit ||
        amount.values.length !== 1 || amount.values[0] !== row.value || amount.relation ||
        /[+−-]\s*$/u.test(row.quote.slice(0, amount.span[0])) ||
        (["uz", "ru", "en"] as const).some(lang => polarity(row.quote, lang) !== "affirmative")) {
      throw new Error("Expected one unambiguous amount and unit in the provision");
    }
    previous = row;
  }
}
