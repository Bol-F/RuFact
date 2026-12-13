import { detectTextLanguage } from "../text-language.ts";
import { MAX_CLAIMS, type ClaimResultV5, type ClaimType, type VerifyLanguage } from "./contract.ts";
import { extractUzDates } from "./extractors.ts";
import { calendarDate } from "./temporal.ts";
import { isFiller } from "./fillers.ts";
import type { ProfileBudget } from "./flags.ts";
import { findRegistryAliases } from "./registry/index.ts";
import { segmentText } from "./segment.ts";
import { toOriginalSpan, type PreparedText } from "./text-prep.ts";
import { cyrillicToLatin1995, normalizeApostrophes } from "./uz-script.ts";

const TOPICS: [RegExp, string][] = [
  [/favqulodda|zilzila|toshqin|наводнен|землетряс|emergency|earthquake|flood/u, "emergencies_weather"],
  [/sogʻliq|tibbiy|kasal|vaksina|ssv\b|эпидем|вакцин|здравоохран|health|vaccine|medical/u, "health"],
  [/maktab|taʼlim|darslar|школ|образован|schools?|education/u, "education_school"],
  [/nafaqa|pensiya|пенси|pension/u, "pensions_social"],
  [/ish haqi|maosh|зарплат|minimum wage|salary/u, "labor_employment"],
  [/dollar|valyuta|kursi|доллар|валют|\busd\b|\beur\b|exchange rate/u, "exchange_rates"],
  [/soliq|налог|tax(?:es)?\b/u, "taxes"],
  [/stavka|ставк|policy rate/u, "monetary_policy"],
  [/energiya|elektr|электр|electricity/u, "energy_fuel"],
  [/metro|avtobus|метро|автобус|bus fare/u, "metro_public_transport"],
  [/farmon|указ|decree/u, "presidential_acts"],
  [/qonun|закон|legislation|\blaw\b/u, "legislation"],
];
const DECISION = /qaror|farmon|qonun|\b(?:pf|pq|vmq)-?\d|постановлен|указ|закон|decree|\blaw\b|resolution|decision/u;
const STATEMENT = /dedi|aytdi|bayonot|xabar berdi|maʼlum qildi|сказал|заявил|сообщил|\b(?:said|announced|stated)\b/u;
const DANGER = /firibgar|xavf|evakuatsiya|zahar|мошенни|эвакуац|опасност|evacuat|danger|scam|fraud/u;
const FINANCIAL = /soʻm|pul|kredit|деньг|сумов|money|payment|loan/u;

function folded(text: string) {
  const lower = text.toLowerCase();
  return normalizeApostrophes(lower + " " + cyrillicToLatin1995(lower));
}

export function priorityOf(claim: ClaimResultV5, main: boolean): number {
  const text = folded(claim.displayQuote);
  if (DANGER.test(text) || ["health", "emergencies_weather"].includes(claim.topic)) return 1;
  if (main) return 2;
  if (claim.claimType.startsWith("official_")) return 3;
  if (FINANCIAL.test(text) || ["taxes", "exchange_rates", "pensions_social", "monetary_policy"].includes(claim.topic)) return 4;
  return /\p{N}/u.test(text) ? 5 : 6;
}

function category(text: string, actor: boolean): ClaimType {
  if (/[«“"][^»”"\n]{3,}[»”"]/u.test(text)) return "quote";
  if (DECISION.test(text)) return "official_decision";
  if (STATEMENT.test(text)) return "official_statement";
  if (actor && /\d/u.test(text)) return "official_statistic";
  return "event";
}

// A candidate match never supplies authority. Do not let a second actor or a job title become the speaker.
function candidate(prepared: PreparedText, start: number, end: number, language: VerifyLanguage, date: string): ClaimResultV5 {
  const [from, to] = toOriginalSpan(prepared, start, end);
  const displayQuote = prepared.text.slice(start, end);
  const quote = prepared.original.slice(from, to);
  const detected = detectTextLanguage(displayQuote);
  const dates = extractUzDates(displayQuote).filter(d => d.kind === "date" && calendarDate(d.value));
  const iso = displayQuote.match(/\b\d{4}-\d{2}-\d{2}\b/gu) ?? [];
  const candidates = [...dates.map(d => d.value), ...iso.filter(calendarDate)];
  const asOf = candidates.length === 1 ? candidates[0] : null;
  const mentions = findRegistryAliases(displayQuote, { asOf: asOf ?? date, reviewDate: date });
  const ids = new Set(mentions.filter(m => m.resolvesAttribution && m.registryId).map(m => m.registryId));
  const actor = ids.size === 1 && mentions.every(m => m.resolvesAttribution) ? [...ids][0] : null;
  const jurisdictions = new Set(mentions.map(m => m.jurisdiction).filter(Boolean));
  const text = folded(displayQuote);
  const explicitUz = /oʻzbekiston|узбекистан|\buzbekistan\b/u.test(text);
  const jurisdiction = jurisdictions.size === 1 ? [...jurisdictions][0]! :
    !mentions.length && explicitUz ? "UZ" : "UNKNOWN";
  const claimType = category(text, mentions.length > 0);
  const topic = TOPICS.find(([pattern]) => pattern.test(text))?.[1] ??
    (claimType === "official_decision" ? "government_decisions" : "general");
  return {
    id: "", quote, displayQuote, displayNotes: prepareDifference(quote, displayQuote),
    span: { start: from, end: to }, kind: "FACTUAL", claimType, topic, jurisdiction, language: detected === "unknown" ? language : detected,
    attributedTo: actor, retyped: false, route: claimType === "official_decision" ? "decree" : "search",
    status: "NOT_CHECKED", verdict: null, basis: null, scope: "claim", asOf, reasons: ["budget"],
    evidence: [], correction: null,
  };
}

function prepareDifference(original: string, shown: string): ClaimResultV5["displayNotes"] {
  return original !== shown && /[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/u.test(original)
    ? ["hidden-characters"] : [];
}

export function selectClaims(prepared: PreparedText, date: string, budget: ProfileBudget) {
  const language = detectTextLanguage(prepared.text);
  const { segments } = segmentText(prepared.text);
  const spans = segments.filter(s => {
    const value = prepared.text.slice(s.start, s.end);
    return /[\p{L}\p{N}]/u.test(value) && !isFiller(value);
  });
  // Inspect every span for priority, including a warning at the end of a long post.
  const ordered = spans.map(({ start, end }, index) => {
    const claim = candidate(prepared, start, end, language, date);
    return { claim, priority: priorityOf(claim, index === 0) };
  }).sort((a, b) => a.priority - b.priority || a.claim.span.start - b.claim.span.start);
  const claims = ordered.slice(0, MAX_CLAIMS).map(x => x.claim);
  let size = Math.min(budget.maxClaims, claims.length);
  // Each search costs one credit. Reserve room for up to two reads per claim in batches of five.
  while (size && size + Math.ceil(Math.min(2 * size, 8) / 5) > budget.maxCreditsPerCheck) size--;
  const selected = claims.slice(0, size);
  claims.sort((a, b) => a.span.start - b.span.start).forEach((c, i) => { c.id = "c" + (i + 1); });
  return { language, claims, selected, omitted: spans.length - claims.length };
}
