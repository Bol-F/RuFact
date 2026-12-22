import type { ClaimResultV5, SourceV5 } from "./contract.ts";
import { extractNumbers, polarity } from "./extractors.ts";
import { claimDay } from "./claim-day.ts";
import { assessSource, isReviewCurrent } from "./authority.ts";
import { REGISTRY_ENTRIES } from "./registry/registry.generated.ts";
import type { RegistryEntry } from "./registry/types";
import { calendarDate } from "./temporal.ts";
import { prepareText } from "./text-prep.ts";
import { normalizeApostrophes } from "./uz-script.ts";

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
  // Exact subject aliases, e.g. a specific tariff in a particular jurisdiction.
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

// Only a veto. Equal numbers never supply positive evidence and a missing period never refutes a claim.
export function conflictingFact(history: FactHistory, asOf: string, today: string, amount: number, unit: string) {
  validateHistory(history);
  if (!calendarDate(asOf) || !calendarDate(today) || history.checkedThrough < asOf ||
      history.checkedThrough > today || history.expiresAt <= today || asOf > today) return null;
  return history.versions.find(row => row.validFrom <= asOf && (!row.validTo || row.validTo >= asOf) &&
    row.unit === unit && row.value !== amount) ?? null;
}

function subjectKey(value: string) {
  return normalizeApostrophes(value.normalize("NFC").toLowerCase());
}

// Optional day prefix must be the whole date or a current-time marker.
// A historical forward supplies its own reference day through c.asOf.
function assertionDay(prefix: string | undefined, reference: string) {
  if (!prefix) return { date: reference, current: false };
  if (/^(?:bugun|hozir|бугун|ҳозир|сегодня|сейчас|today|now)$/iu.test(prefix)) return { date: reference, current: true };
  const { asOf, span } = claimDay(prefix);
  return asOf && span && span[0] === 0 && span[1] === prefix.length ? { date: asOf, current: false } : null;
}

// Closed grammar for single-value assertions. A matching number somewhere in free text is insufficient.
export function compareSnapshot(c: ClaimResultV5, histories: readonly FactHistory[], today: string,
  entries: readonly RegistryEntry[] = REGISTRY_ENTRIES) {
  if (!histories.length || !calendarDate(today) || c.jurisdiction !== "UZ" || c.kind !== "FACTUAL" ||
      c.claimType === "quote" || c.claimType === "official_statement") return null;
  const match = /^(?:([^:=]{1,48}): )?([^:=]+) = (\d{1,12}(?:[.,]\d{1,2})?) (UZS|USD|EUR|%|soʻm|сўм|foiz)\.?$/iu.exec(
    normalizeApostrophes(c.displayQuote));
  if (!match) return null;
  const assertion = assertionDay(match[1], c.asOf ?? today);
  if (!assertion || !calendarDate(assertion.date) || assertion.date > today ||
      c.asOf && assertion.date !== c.asOf) return null;
  const { date, current } = assertion;
  const subject = subjectKey(match[2]);
  const unit = /^(?:soʻm|сўм)$/iu.test(match[4]) ? "UZS" : /^foiz$/iu.test(match[4]) ? "%" : match[4].toUpperCase();
  const matches = histories.filter(h => h.jurisdiction === c.jurisdiction && h.topic === c.topic &&
    h.aliases.some(a => subjectKey(a) === subject));
  if (matches.length !== 1) return null;
  const history = matches[0];
  validateHistory(history, entries);
  if (history.checkedThrough < date || history.checkedThrough > today || history.expiresAt <= today) return null;
  const row = history.versions.find(r => r.validFrom <= date && (!r.validTo || r.validTo >= date));
  if (!row || row.unit !== unit || (c.attributedTo && c.attributedTo !== row.publisher)) return null;
  const authority = provisionAuthority(history, row, today, date, entries);
  if (!authority) return null;
  const { group } = authority;
  const value = Number(match[3].replace(",", "."));
  const equal = value === row.value;
  const previous = !equal && current ? history.versions.findLast(r =>
    r.validTo && r.validTo < date && r.publisher === row.publisher && r.provision === row.provision &&
    r.unit === unit && r.value === value && provisionAuthority(history, r, today, r.validFrom, entries)) : null;
  const uncertain = !equal && !match[1];
  const id = c.id + "-provision";
  const sourceFor = (r: FactVersion, id: string): SourceV5 => ({
    id, url:r.sourceUrl, title:r.act.kind + " " + r.act.number + " · " + r.provision + " · " + r.validFrom + " – " + (r.validTo ?? history.checkedThrough),
    displayHost:new URL(r.sourceUrl).hostname, origin:"reviewed-snapshot", registryId:r.publisher,
    group, standing:"primary", publishedDate:null, dateOrigin:"unknown",
  });
  const sources = [sourceFor(row, id)];
  const result: ClaimResultV5 = {
    ...c, route:"facts", asOf:date, status:"CHECKED", basis:"deterministic",
    verdict:equal ? "SUPPORTED" : previous ? "OUTDATED" : uncertain ? "UNVERIFIED" : "CONTRADICTED",
    reasons:uncertain ? ["date-ambiguous"] : match[1] ? [] : ["as-of-reference-date"],
    evidence:[{sourceId:id, kind:"data", quote:row.quote, displayQuote:row.quote, displayNotes:[],
      stance:equal ? "supports" : uncertain ? "context" : "refutes", provenance:"page", standing:"primary", group,
      mismatch:equal || uncertain ? null : "number"}],
    correction:equal || uncertain ? null : {kind:"number",claimed:match[3],source:String(row.value),sourceId:id,asOf:date},
  };
  if (previous) {
    const old = sourceFor(previous, id + "-prior");
    sources.push(old);
    result.evidence.push({sourceId:old.id, kind:"data", quote:previous.quote, displayQuote:previous.quote, displayNotes:[],
      stance:"context", provenance:"page", standing:"primary", group, mismatch:"date"});
  }
  return { result, sources, rejected:0 };
}

export function factChanges(history: FactHistory, since: string) {
  validateHistory(history);
  if (!calendarDate(since)) throw new Error("Invalid comparison date");
  return history.versions.slice(1).flatMap((row, i) => {
    const previous = history.versions[i];
    if (row.validFrom <= since || row.value === previous.value) return [];
    return [{ previous: previous.value, value: row.value, unit: row.unit, appliesFrom: row.validFrom,
      previousSource: previous.sourceUrl, source: row.sourceUrl, provision: row.provision }];
  });
}
