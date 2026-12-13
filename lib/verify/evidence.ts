import { assessSource, type AuthorityClaim } from "./authority.ts";
import {
  MAX_EVIDENCE_PER_CLAIM, type ClaimEvidenceV5, type ClaimResultV5, type ClaimVerdict,
  type SourceV5, type UnverifiedReason,
} from "./contract.ts";
import { extractNumbers, extractUzDates, negationFlags, polarity } from "./extractors.ts";
import { conflictingFact, type FactHistory } from "./facts.ts";
import { isFiller } from "./fillers.ts";
import { originGroups } from "./independence.ts";
import { findRegistryAliases, getRegistryEntry } from "./registry/index.ts";
import { segmentText } from "./segment.ts";
import { timeGate, type Timeline } from "./temporal.ts";
import { prepareText } from "./text-prep.ts";
import { analysisText, type Lang } from "./uz-script.ts";

export interface Page {
  url: string;
  title: string;
  text: string;
  provenance: "page" | "snippet";
  published?: string;
  // Trusted metadata only, never supplied by the model.
  timeline?: Omit<Timeline, "published">;
  primaryUrl?: string;
}

export interface Assessment {
  verdict: "SUPPORTED" | "CONTRADICTED" | "UNVERIFIED" | "OUTDATED";
  citations: { index: number; quote: string; stance: "supports" | "refutes" | "context" }[];
}

const CURRENT = /(?:^|[^\p{L}])(?:bugun|ertaga|hozir|kecha|joriy|shu oydan|бугун|эртага|ҳозир|кеча|сегодня|завтра|сейчас|today|tomorrow|currently|now)(?!\p{L})/iu;
const REPORT = /ko[ʻʼ'‘’]ra|xabariga|ma[ʻʼ'‘’]lumotiga|кўра|по данным|сообщает|according to|reported by/iu;

function comparable(text: string, lang: Lang) {
  return analysisText(text, lang).text.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function numbersIn(text: string, lang: Lang) {
  return extractNumbers(text, lang).map(hit => hit.values.length === 1
    ? String(hit.values[0]) + ":" + (hit.unit ?? "") + ":" + (hit.relation ?? "") : null);
}

function factualParts(text: string) {
  return segmentText(text).segments.map(s => text.slice(s.start, s.end))
    .filter(part => /[\p{L}\p{N}]/u.test(part) && !isFiller(part));
}

export function mergedPolarity(text: string, lang: Lang) {
  const values = new Set(factualParts(text).map(part => polarity(part, lang)));
  return values.size === 1 ? [...values][0] : "unclear";
}

// Verify the whole claim, even when a model attaches both sentences to the same citation.
export function supportFailure(text: string, quote: string, lang: Lang): UnverifiedReason | null {
  const expected = factualParts(text);
  if (!expected.length) return "insufficient-coverage";
  const actual = factualParts(quote);
  const signs = (s: string) => s.match(/(?:^|\s)[+−-]\s*\d+/gu)?.map(x => x.trim()).join("|") ?? "";
  if (signs(text) !== signs(quote)) return "number-not-in-evidence";
  const numbers = numbersIn(quote, lang);
  if (numbersIn(text, lang).some(n => n === null || !numbers.includes(n))) return "number-not-in-evidence";
  if (lang === "uz") {
    const dates = extractUzDates(quote);
    if (extractUzDates(text).some(d => !dates.some(x => d.value === x.value && d.relation === x.relation))) {
      return "date-not-in-evidence";
    }
  }
  if (negationFlags(quote, lang).some(n => n.kind === "denial")) return "denial-veto";
  const used = new Set<number>();
  for (const part of expected) {
    const key = comparable(part, lang);
    const index = actual.findIndex((sentence, i) => !used.has(i) &&
      (" " + comparable(sentence, lang) + " ").includes(" " + key + " "));
    if (index === -1) return "insufficient-coverage";
    used.add(index);
    const a = polarity(part, lang), b = polarity(actual[index], lang);
    if (a === "unclear" || b === "unclear" || a !== b) return "polarity-veto";
  }
  return null;
}

function mismatch(text: string, quote: string, lang: Lang): ClaimEvidenceV5["mismatch"] {
  if (factualParts(text).length !== 1 || factualParts(quote).length !== 1) return null;
  const a = mergedPolarity(text, lang), b = mergedPolarity(quote, lang);
  if (a === "unclear" || b === "unclear") return null;
  const left = extractNumbers(text, lang), right = extractNumbers(quote, lang);
  if (left.length === 1 && right.length === 1 && !left[0].relation && !right[0].relation &&
      left[0].unit && left[0].unit === right[0].unit && left[0].values.length === 1 &&
      right[0].values.length === 1 && left[0].values[0] !== right[0].values[0]) {
    const withoutNumber = (s: string, [start, end]: readonly [number, number]) =>
      comparable(s.slice(0, start) + " " + s.slice(end), lang);
    const subject = withoutNumber(text, left[0].span);
    if (subject.length >= 5 && subject === withoutNumber(quote, right[0].span)) return "number";
  }
  if (a === b) return null;
  const affirmative = comparable(a === "affirmative" ? text : quote, lang);
  const negative = a === "negated" ? text : quote;
  const markers = negationFlags(negative, lang).filter(n => n.kind === "particle");
  if (markers.length !== 1 || affirmative.length < 5) return null;
  const [start, end] = markers[0].span;
  return affirmative === comparable(negative.slice(0, start) + " " + negative.slice(end), lang) ? "polarity" : null;
}

export function authorityClaim(c: ClaimResultV5, today: string, claimDate: string): AuthorityClaim {
  return { claimType: c.claimType, topic: c.topic, jurisdiction: c.jurisdiction, attributedTo: c.attributedTo,
    referenceDate: today, claimDate, route: c.route };
}

function quotedWords(text: string) {
  return /[«“"]([^»”"\n]{3,})[»”"]/u.exec(text)?.[1];
}

export function validateAssessment(
  claim: ClaimResultV5, pages: Page[], assessment: Assessment, today: string, referenceDate: string,
  histories: readonly FactHistory[] = [],
) {
  const result: ClaimResultV5 = { ...claim, status: "CHECKED", verdict: "UNVERIFIED", basis: "evidence",
    evidence: [], reasons: [], correction: null };
  const sources: SourceV5[] = [];
  let rejected = 0;
  let failure: UnverifiedReason = pages.length ? "model-unverified" : "no-sources";
  const lang = claim.language === "unknown" ? "uz" : claim.language;
  const text = claim.displayQuote;
  const current = CURRENT.test(text);
  const speaker = claim.claimType === "official_statement" || claim.claimType === "quote";
  const date = claim.asOf ?? referenceDate;
  const context = authorityClaim(claim, today, date);
  const origins = [];
  const seen = new Set<number>();
  if (speaker) result.authenticity = "not-found";
  for (const citation of assessment.citations.slice(0, MAX_EVIDENCE_PER_CLAIM)) {
    const page = pages[citation.index];
    if (!page || seen.has(citation.index) || !citation.quote.trim() || citation.quote.length > 800 ||
        !page.text.includes(citation.quote)) {
      rejected++;
      failure = "quote-not-found";
      continue;
    }
    seen.add(citation.index);
    if (page.provenance !== "page") { failure = "page-not-read"; continue; }
    const authority = assessSource(page.url, context, { provenance: "page" });
    if (!["primary", "official", "secondary"].includes(authority.standing)) {
      failure = "no-primary-source";
      continue;
    }
    const prepared = prepareText(citation.quote);
    const quote = prepared.text;
    const offset = page.text.indexOf(citation.quote);
    const surrounding = segmentText(page.text).coarse.filter(s => s.start < offset + citation.quote.length && s.end > offset)
      .map(s => page.text.slice(s.start,s.end)).join(" ");
    if (negationFlags(surrounding, lang).some(n => n.kind === "denial") ||
        mergedPolarity(surrounding, lang) !== mergedPolarity(quote, lang)) {
      failure = "denial-veto";
      continue;
    }
    const check = timeGate(assessment.verdict, date, { ...page.timeline, published: page.published }, current);
    if (check.reason) { failure = check.reason; continue; }
    const sourceId = claim.id + "-s" + (sources.length + 1);
    if (speaker && authority.standing === "primary") {
      const speakers = findRegistryAliases(surrounding, { asOf:date, reviewDate:today });
      if (!claim.attributedTo || !speakers.some(m => m.resolvesAttribution && m.registryId === claim.attributedTo) ||
          speakers.some(m => !m.resolvesAttribution || m.registryId !== claim.attributedTo)) {
        failure = "quote-not-found";
        continue;
      }
    }
    const words = quotedWords(text);
    const quoted = words && comparable(words, lang);
    if (quoted && !quote.includes(words!)) { failure = "quote-not-found"; continue; }
    const target = speaker && quoted ? words! : text;
    const failed = supportFailure(target, quote, lang);
    const difference = mismatch(target, quote, lang);
    let stance = citation.stance;
    if (stance === "supports" && failed) { stance = "context"; failure = failed; }
    if (stance === "refutes" && !difference) { stance = "context"; failure = "polarity-veto"; }
    if (speaker && stance === "supports" && result.authenticity !== "primary") {
      result.authenticity = authority.scope === "statement-made" && authority.standing === "primary" ? "primary" : "secondary-only";
    }
    const url = new URL(page.url);
    const owner = authority.registryId ? getRegistryEntry(authority.registryId) : null;
    const reportedBy = REPORT.test(quote) ? findRegistryAliases(quote).find(m => m.resolvesAttribution)?.registryId : null;
    origins.push({ url: page.url, quote, group: authority.group, publisher: owner?.publisherKey,
      primaryUrl: page.primaryUrl, attributedTo: reportedBy ?? authority.registryId });
    sources.push({ id: sourceId, url: page.url, displayHost: url.hostname, title: page.title,
      registryId: authority.registryId, group: authority.group, standing: authority.standing,
      publishedDate: page.published ?? null, dateOrigin: page.published ? "provider" : "unknown", origin: "tavily" });
    result.evidence.push({ sourceId, kind: "quote", quote: citation.quote, displayQuote: quote,
      displayNotes: prepared.hiddenChars ? ["hidden-characters"] : [], stance, provenance: "page",
      standing: authority.standing, group: authority.group, mismatch: difference });
  }
  const clusters = originGroups(origins);
  result.evidence.forEach((e, i) => { e.group = claim.id + "-" + clusters[i]; });
  const supports = result.evidence.filter(e => e.stance === "supports");
  const refutes = result.evidence.filter(e => e.stance === "refutes");
  const primaryOnly = speaker || claim.claimType.startsWith("official_") || claim.claimType === "scientific";
  const adequate = (side: ClaimEvidenceV5[]) => side.some(e => e.standing === "primary") ||
    (!primaryOnly && new Set(side.map(e => e.group)).size >= 2);
  const done = (verdict: ClaimVerdict, reason?: UnverifiedReason) => {
    result.verdict = verdict;
    if (reason) result.reasons.push(reason);
    return { result, sources, rejected };
  };
  if (assessment.verdict === "UNVERIFIED" || rejected) return done("UNVERIFIED", failure);
  if (supports.length && refutes.length) {
    return supports.some(a => refutes.some(b => b.group !== a.group))
      ? done("CONFLICTING") : done("UNVERIFIED", "unreported-conflict");
  }
  if (assessment.verdict === "CONTRADICTED" && adequate(refutes)) {
    if (speaker) { result.authenticity = "denied"; result.scope = "statement-made"; }
    return done("CONTRADICTED");
  }
  if (assessment.verdict === "SUPPORTED" && adequate(supports)) {
    if (speaker) {
      if (result.authenticity !== "primary") return done("UNVERIFIED", "no-primary-source");
      result.scope = "statement-made";
    }
    const amounts = extractNumbers(text, lang).filter(n => n.unit && !n.relation && n.values.length === 1);
    if (amounts.length === 1 && histories.some(h => h.topic === claim.topic && h.jurisdiction === claim.jurisdiction &&
        h.aliases.some(alias => comparable(text, lang).includes(comparable(alias, lang))) &&
        conflictingFact(h, date, today, amounts[0].values[0], amounts[0].unit!))) {
      return done("UNVERIFIED", "snapshot-mismatch");
    }
    if (claim.claimType === "official_decision") result.reasons.push("amendments-not-checked");
    return done("SUPPORTED");
  }
  if (assessment.verdict === "OUTDATED" && adequate(supports)) return done("OUTDATED");
  return done("UNVERIFIED", supports.length || refutes.length ? primaryOnly ? "no-primary-source" : "no-second-group" : failure);
}
