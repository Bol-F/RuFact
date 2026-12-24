import { dateMentions, monthsIn } from "#src/modules/language/domain/rules/dates.ts";
import { figuresIn } from "#src/modules/language/domain/rules/figures.ts";
import type { Lang } from "#src/modules/language/domain/uz-script.ts";
import type { GeminiAssessment, TavilyEvidence } from "../domain/assessment.ts";
import type { SubjectScope } from "./evidence/route.ts";

/**
 * A claim often ends "not confirmed" because the pages that settle it are written in another language: few pages about a
 * world event are in Uzbek, and much of what happens in Uzbekistan is never written up in English. Such a claim is
 * searched once more in another language. The second search never replaces a verdict: it runs only where the first one
 * found none.
 */
export type SecondSearchLanguage = Lang;

/**
 * Which language to try next. For Uzbek text English found more than Russian or as much on every topic measured
 * (docs/MODEL_IMPROVEMENT_PLAN.md, section 4). A Russian or English text about Uzbekistan goes to the Uzbek pages, and
 * one about the wider world to the other world language.
 */
export function nextLanguage(from: Lang, scope: SubjectScope): SecondSearchLanguage {
  if (from === "uz") return "en";
  return scope === "local" ? "uz" : from === "ru" ? "en" : "ru";
}

const MAX_CLAIM_LENGTH = 600;

/** Three pages from each search were what the measured version read. */
const PAGES_EACH = 3;
const MAX_PAGES = 6;

/**
 * What to search for again, or null when a second search cannot help: a verdict was reached, nothing factual is open,
 * or the services themselves are down.
 */
export function openClaim(assessment: GeminiAssessment, text: string, settled: readonly string[] = []): string | null {
  if (assessment.status === "unavailable") {
    return assessment.reason === "invalid-response" || assessment.reason === "no-search-results" ? text.trim().slice(0, MAX_CLAIM_LENGTH) : null;
  }
  if (assessment.label !== "UNSURE") return null;
  const open = assessment.claims.find(claim => claim.kind === "FACTUAL" && !settled.includes(claim.id) && (claim.assessment === "UNVERIFIED" || claim.assessment === "MIXED"));
  return open ? open.quote.slice(0, MAX_CLAIM_LENGTH) : null;
}

const numbers = (text: string) => [...new Set(figuresIn(text).map(({ digits, decimals, scale }) => `${digits}:${decimals}:${scale}`))].sort().join(" ");
const dates = (text: string) => [...new Set(dateMentions(text).map(({ year, month, day }) => `${year}-${month ?? ""}-${day ?? ""}`))].sort().join(" ");
const months = (text: string) => [...new Set(monthsIn(text))].sort().join(" ");

/** A query that says another number or date would find pages about another event. */
export function keepsTheFacts(claim: string, query: string) {
  return numbers(claim) === numbers(query) && dates(claim) === dates(query) && months(claim) === months(query);
}

/** Three pages from each search, the first search's pages first. A place that one search leaves empty goes to the other. */
export function mergeEvidence(first: TavilyEvidence | null, second: TavilyEvidence): TavilyEvidence {
  const address = (url: string) => url.toLowerCase().replace(/^https?:\/\/(?:www\.)?/u, "").replace(/[#?].*$/u, "").replace(/\/$/u, "");
  const known = new Set(first?.sources.map(source => address(source.url)));
  const before = first?.sources ?? [];
  const added = second.sources.filter(source => !known.has(address(source.url)));
  const room = Math.max(PAGES_EACH, MAX_PAGES - added.length);
  const kept = before.slice(0, room);
  return {
    query: first?.query ?? second.query,
    queries: [...new Set([...(first ? [first.query] : []), second.query])],
    sources: [...kept, ...added.slice(0, MAX_PAGES - kept.length)].map((source, index) => ({ ...source, id: `source-${index + 1}` })),
  };
}
