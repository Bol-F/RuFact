import type { ClaimResultV5, SourceV5 } from "./contract.ts";
import { extractNumbers } from "./extractors.ts";
import { isReviewCurrent, validOn } from "./authority.ts";
import { anchorForHost, resolveSourceUrl, getRegistryEntry } from "./registry/index.ts";
import { calendarDate } from "./temporal.ts";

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

export function validateHistory(history: FactHistory) {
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
    const anchor = anchorForHost(url.hostname);
    const resolved = resolveSourceUrl(row.sourceUrl);
    const entry = getRegistryEntry(row.publisher);
    const pinned = anchor?.registryId === row.publisher && anchor.standing === "primary" && anchor.access === "extract";
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        (!pinned && (!resolved || row.publisher !== resolved.registryId || resolved.verification !== "linked-from-official" ||
          !entry || !isReviewCurrent(entry, history.checkedThrough) || !validOn(entry, row.validFrom) ||
          entry.jurisdiction !== history.jurisdiction || !entry.authority.some(a => a.topic === history.topic)))) {
      throw new Error("Unknown or unreviewed publisher");
    }
    if (!Number.isFinite(row.value) || !row.unit.trim() || !extractNumbers(row.quote).some(n =>
      n.unit === row.unit && n.values.length === 1 && n.values[0] === row.value && !n.relation)) {
      throw new Error("Value and unit must appear together in the provision");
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

// Closed grammar for single-value assertions. A matching number somewhere in free text is insufficient.
// A dated comparison needs an explicit ISO prefix. No other publisher, period or qualifier is inferred.
export function compareSnapshot(c: ClaimResultV5, histories: readonly FactHistory[], today: string) {
  if (!histories.length || c.jurisdiction !== "UZ" || c.claimType === "quote") return null;
  const match = /^(?:(\d{4}-\d{2}-\d{2}): )?([^=]+) = (\d{1,12}(?:[.,]\d{1,2})?) (UZS|USD|EUR|%|soʻm|сўм|foiz)\.?$/iu.exec(c.displayQuote);
  if (!match) return null;
  const date = match[1] ?? c.asOf ?? today;
  if (!calendarDate(date) || date > today) return null;
  const subject = match[2].toLowerCase();
  const unit = /^(?:soʻm|сўм)$/iu.test(match[4]) ? "UZS" : /^foiz$/iu.test(match[4]) ? "%" : match[4].toUpperCase();
  const matches = histories.filter(h => h.jurisdiction === c.jurisdiction && h.topic === c.topic &&
    h.aliases.some(a => a.toLowerCase() === subject));
  if (matches.length !== 1) return null;
  const history = matches[0];
  validateHistory(history);
  if (history.checkedThrough < date || history.checkedThrough > today || history.expiresAt <= today) return null;
  const row = history.versions.find(r => r.validFrom <= date && (!r.validTo || r.validTo >= date));
  if (!row || row.unit !== unit || (c.attributedTo && c.attributedTo !== row.publisher)) return null;
  const publisher = getRegistryEntry(row.publisher);
  if (row.publisher !== "uz.president" && (!publisher || !isReviewCurrent(publisher, today))) return null;
  const equal = Number(match[3].replace(",", ".")) === row.value;
  const id = c.id + "-provision";
  const source: SourceV5 = {
    id, url:row.sourceUrl, title:row.act.kind + " " + row.act.number + " · " + row.provision,
    displayHost:new URL(row.sourceUrl).hostname, origin:"reviewed-snapshot", registryId:row.publisher,
    group:"grp.uz-state", standing:"primary", publishedDate:null, dateOrigin:"unknown",
  };
  const result: ClaimResultV5 = {
    ...c, route:"facts", asOf:date, status:"CHECKED", basis:"deterministic",
    verdict:equal ? "SUPPORTED" : "CONTRADICTED", reasons:match[1] ? [] : ["as-of-reference-date"],
    evidence:[{sourceId:id, kind:"data", quote:row.quote, displayQuote:row.quote, displayNotes:[],
      stance:equal ? "supports" : "refutes", provenance:"page", standing:"primary", group:source.group,
      mismatch:equal ? null : "number"}],
    correction:equal ? null : {kind:"number",claimed:match[3],source:String(row.value),sourceId:id,asOf:date},
  };
  return { result, sources:[source], rejected:0 };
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
