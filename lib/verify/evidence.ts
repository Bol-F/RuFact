import { assessSource, type AuthorityClaim } from "./authority.ts";
import { claimDay } from "./claim-day.ts";
import {
  MAX_EVIDENCE_PER_CLAIM, type ClaimEvidenceV5, type ClaimResultV5, type ClaimVerdict,
  type SourceV5, type UnverifiedReason,
} from "./contract.ts";
import { citationContext, conflictCheck, denial, mismatch, sentenceKey, supportFailure } from "./evidence-text.ts";
import { extractNumbers, extractUzDates } from "./extractors.ts";
import { conflictingFact, type FactHistory } from "./facts.ts";
import { originGroups } from "./independence.ts";
import { findRegistryAliases, getRegistryEntry } from "./registry/index.ts";
import { STATE_BODY_KINDS, STATE_GROUP, type RegistryKind } from "./registry/types.ts";
import { segmentText } from "./segment.ts";
import { timeGate, type Timeline } from "./temporal.ts";
import { prepareText } from "./text-prep.ts";
import { strictKey } from "./uz-script.ts";
export { mergedPolarity, supportFailure } from "./evidence-text.ts";

export interface Page {
  url: string;
  title: string;
  text: string;
  /** Exact contiguous portions shown to the assessor, when shorter than the page. */
  passages?: readonly string[];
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

const CURRENT = /(?<!\p{L})(?:bugun|ertaga|hozir|kecha|joriy|shu oydan|бугун|эртага|ҳозир|кеча|сегодня|завтра|сейчас|вчера|today|tomorrow|yesterday|currently|now)(?!\p{L})/iu;
const FUTURE = /(?<!\p{L})(?:ertaga|эртага|завтра|tomorrow)(?!\p{L})/iu;
const REPORT = /ko[ʻʼ'‘’]ra|xabariga|ma[ʻʼ'‘’]lumotiga|кўра|хабарига|маълумотига|по данным|сообщает|со ссылкой|according to|reported by|citing/iu;
const state = new Set<RegistryKind>([...STATE_BODY_KINDS, "state_media"]);

// Include the publishing organisation as well as every identifiable upstream
// group. A source reference only merges groups and can never confer authority.
function reportedGroups(sentence: string, date: string, today: string) {
  if (!REPORT.test(sentence)) return [];
  return findRegistryAliases(sentence, { asOf: date, reviewDate: today }).flatMap(m => {
    const entry = m.registryId && getRegistryEntry(m.registryId);
    if (!entry || !m.resolvesAttribution) return [];
    return [state.has(entry.kind) ? STATE_GROUP : entry.independenceGroup ?? "grp." + entry.id];
  });
}

export function authorityClaim(c: ClaimResultV5, today: string, claimDate: string): AuthorityClaim {
  return { claimType: c.claimType, topic: c.topic, jurisdiction: c.jurisdiction, attributedTo: c.attributedTo,
    referenceDate: today, claimDate, route: c.route };
}

function quotedWords(text: string) {
  return /[«“"]([^»”"\n]{3,})[»”"]/u.exec(text)?.[1];
}

// An organisation mentioned in a report is not necessarily the speaker. Accept
// direct frames only. Titles in quotation marks alone never establish speech.
function attachedSpeaker(sentence: string, claim: ClaimResultV5, date: string, today: string) {
  const [speaker, other] = findRegistryAliases(sentence, { asOf: date, reviewDate: today });
  if (!claim.attributedTo || !speaker?.resolvesAttribution || other || speaker.registryId !== claim.attributedTo) return false;
  const tail = sentence.slice(speaker.end).trim().replace(/^of Uzbekistan\s+/iu, "")
    .replace(/[«“"][^»”"\n]{3,}[»”"]/u, "#").replace(/[\s,:.!\-—]+/gu, " ").trim();
  const verb = /^(?:dedi|aytdi|xabar berdi|ma[ʼʻ‘’']lum qildi|ta[ʼʻ‘’']kidladi|деди|айтди|хабар берди|маълум қилди|таъкидлади|сказал[аи]?|заявил[аи]?|сообщил[аи]?|объявил[аи]?|said|announced|stated|reported)(?!\p{L})/iu;
  if (claim.claimType === "quote") {
    const words = quotedWords(claim.displayQuote);
    if (!words || quotedWords(sentence) !== words) return false;
    return (tail.startsWith("# ") || tail.endsWith(" #")) && tail.replace(/^# | #$/u, "").replace(verb, "") === "";
  }
  return verb.test(tail);
}

// Only a denial of the speech act itself counts. Replacing a negation inside
// the quotation would change the exact words, which are checked separately.
function affirmativeFrame(sentence: string) {
  return sentence.replace(/(?<!\p{L})demadi(?!\p{L})/iu, "dedi")
    .replace(/(?<!\p{L})демади(?!\p{L})/iu, "деди")
    .replace(/(?<!\p{L})не (сказал[аи]?|заявил[аи]?)(?!\p{L})/iu, "$1")
    .replace(/\bdid not say\b/iu, "said");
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
  const day = claimDay(text);
  const current = CURRENT.test(text) || extractUzDates(text).some(d => d.kind === "relative");
  const speaker = claim.claimType === "official_statement" || claim.claimType === "quote";
  const date = claim.asOf ?? day.asOf ?? referenceDate;
  const context = authorityClaim(claim, today, date);
  const origins = [];
  const seen = new Set<number>();
  if (speaker) {
    result.scope = "statement-made";
    result.authenticity = "not-found";
  }
  if (day.ambiguous || day.asOf && day.asOf !== date || current && date !== referenceDate ||
      date > today || !speaker && FUTURE.test(text)) {
    result.reasons.push("date-ambiguous");
    return { result, sources, rejected };
  }
  const assessed = pages.map(page => {
    const authority = assessSource(page.url, context, { provenance: page.provenance });
    const reason = page.published && page.published > today ? "date-mismatch" :
      day.asOf && page.published && page.published < day.asOf && !page.timeline ? "evidence-older-than-claim" :
      timeGate(assessment.verdict, date, { ...page.timeline, published: page.published }, current).reason;
    const eligible = ["primary", "official", "secondary"].includes(authority.standing) && page.provenance === "page";
    return { authority, reason, segments: eligible && !reason ? segmentText(page.text) : null };
  });
  for (const citation of assessment.citations.slice(0, MAX_EVIDENCE_PER_CLAIM)) {
    const page = pages[citation.index];
    if (!page || seen.has(citation.index) || !citation.quote.trim() || citation.quote.length > 800 ||
        !page.text.includes(citation.quote) || (page.passages &&
          !page.passages.some(p => p.includes(citation.quote) && page.text.includes(p)))) {
      rejected++;
      failure = "quote-not-found";
      continue;
    }
    seen.add(citation.index);
    if (page.provenance !== "page") { failure = "page-not-read"; continue; }
    const { authority, reason, segments } = assessed[citation.index];
    if (!segments) { failure = reason ?? "no-primary-source"; continue; }
    const prepared = prepareText(citation.quote);
    const quote = prepared.text;
    const located = citationContext(page.text, segments.coarse, citation.quote);
    if (!located) { failure = "quote-not-found"; rejected++; continue; }
    if (located.denied || denial(page.title)) { failure = "denial-veto"; continue; }
    const { sentence } = located;
    const sourceId = claim.id + "-s" + (sources.length + 1);
    const words = quotedWords(text);
    const frame = speaker && words && quotedWords(sentence) === words ? affirmativeFrame(sentence) : sentence;
    const directDenial = frame !== sentence && sentenceKey(frame, lang) === sentenceKey(text, lang);
    if (speaker && !attachedSpeaker(directDenial ? frame : sentence, claim, date, today) ||
        words && !quote.includes(words)) {
      failure = "quote-not-found";
      continue;
    }
    const fullSentence = sentenceKey(quote, lang) === sentenceKey(sentence, lang);
    if (!fullSentence && !(speaker && words && quote === words)) {
      failure = "insufficient-coverage";
      continue;
    }
    const failed = supportFailure(text, sentence, lang);
    // A different amount or negation inside a quotation does not prove that
    // the original statement was never made.
    const difference = directDenial && fullSentence ? "polarity" : speaker || !failed ? null : mismatch(text, sentence, lang);
    let stance = citation.stance;
    if (stance === "supports" && failed) { stance = "context"; failure = failed; }
    if (stance === "refutes" && !difference) { stance = "context"; failure = "polarity-veto"; }
    const url = new URL(page.url);
    const owner = authority.registryId ? getRegistryEntry(authority.registryId) : null;
    origins.push({ url: page.url, quote, group: authority.group, publisher: owner?.publisherKey,
      pageText: page.text, primaryUrl: page.primaryUrl, attributedGroups: reportedGroups(sentence, date, today) });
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
  const publisher = (e: ClaimEvidenceV5) => sources.find(s => s.id === e.sourceId)?.group;
  const adequate = (side: ClaimEvidenceV5[]) => side.some(e => e.standing === "primary") ||
    (!primaryOnly && new Set(side.filter(publisher).map(e => e.group)).size >= 2);
  const done = (verdict: ClaimVerdict, reason?: UnverifiedReason) => {
    result.verdict = verdict;
    if (reason) result.reasons.push(reason);
    return { result, sources, rejected };
  };
  if (assessment.verdict === "UNVERIFIED" || rejected) return done("UNVERIFIED", failure);
  if (supports.length && refutes.length) {
    // Conflicts use publisher groups, corroboration uses original sources.
    return supports.some(a => publisher(a) && refutes.some(b => publisher(b) && publisher(b) !== publisher(a)))
      ? done("CONFLICTING") : done("UNVERIFIED", "unreported-conflict");
  }
  const refuting = assessment.verdict === "CONTRADICTED";
  if (adequate(refuting ? refutes : supports)) {
    for (const [i, { segments }] of assessed.entries()) {
      if (!segments) continue;
      const veto = conflictCheck(text, pages[i].text, segments.segments, lang, refuting);
      if (veto) return done("UNVERIFIED", veto);
    }
  }
  if (refuting && adequate(refutes)) {
    if (speaker) result.authenticity = "denied";
    return done("CONTRADICTED");
  }
  if (speaker && supports.length) result.authenticity = adequate(supports) ? "primary" : "secondary-only";
  if (assessment.verdict === "SUPPORTED" && adequate(supports)) {
    if (speaker) return done("SUPPORTED");
    const amounts = extractNumbers(text, lang).filter(n => n.unit && !n.relation && n.values.length === 1);
    if (histories.some(h => h.topic === claim.topic && h.jurisdiction === claim.jurisdiction &&
        h.aliases.some(alias => strictKey(text, lang).includes(strictKey(alias, lang))) &&
        amounts.some(n => conflictingFact(h, date, today, n.values[0], n.unit!)))) {
      return done("UNVERIFIED", "snapshot-mismatch");
    }
    if (claim.claimType === "official_decision") result.reasons.push("amendments-not-checked");
    return done("SUPPORTED");
  }
  if (assessment.verdict === "OUTDATED" && adequate(supports)) return done("OUTDATED");
  return done("UNVERIFIED", supports.length || refutes.length ? primaryOnly ? "no-primary-source" : "no-second-group" : failure);
}
