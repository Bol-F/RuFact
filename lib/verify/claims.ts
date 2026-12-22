import { detectTextLanguage } from "../text-language.ts";
import { MAX_CLAIMS, type ClaimKind, type ClaimResultV5, type ClaimType, type VerifyLanguage } from "./contract.ts";
import { claimDay } from "./claim-day.ts";
import { countryHint } from "./entities-countries.ts";
import { polarity } from "./extractors.ts";
import { isFiller } from "./fillers.ts";
import type { ProfileBudget } from "./flags.ts";
import { findRegistryAliases } from "./registry/index.ts";
import { segmentText, type SentenceSpan } from "./segment.ts";
import { toOriginalSpan, type PreparedText } from "./text-prep.ts";
import { cyrillicToLatin1995, keyedWords, normalizeApostrophes } from "./uz-script.ts";

const TOPICS: [RegExp, string][] = [
  [/favqulodda|zilzila|toshqin|наводнен|землетряс|emergency|earthquake|flood/u, "emergencies_weather"],
  [/sogʻliq|tibbiy|kasal|vaksina|ssv\b|эпидем|вакцин|здравоохран|health|vaccine|medical/u, "health"],
  [/maktab|taʼlim|darslar|школ|образован|schools?|education/u, "education_school"],
  [/nafaqa|pensiya|пенси|pension/u, "pensions_social"],
  [/ish haqi|maosh|зарплат|minimum wage|salary/u, "labor_employment"],
  [/dollar|valyuta|kursi|yevro|rubl|доллар|валют|евро|рубл|\b(?:usd|eur|rub|euro|rou?ble)\b|exchange rate/u, "exchange_rates"],
  [/soliq|налог|tax(?:es)?\b/u, "taxes"],
  [/stavka|ставк|policy rate/u, "monetary_policy"],
  [/energiya|elektr|электр|electricity/u, "energy_fuel"],
  [/metro|avtobus|метро|автобус|bus fare/u, "metro_public_transport"],
  [/farmon|указ|decree/u, "presidential_acts"],
  [/qonun|закон|legislation|\blaw\b/u, "legislation"],
];
// Legal names of amounts that no topic word above covers. They replace only the topic "general", so a sentence that
// also names a decree, a resolution or a tax keeps the topic it has.
const AMOUNTS: [RegExp, string][] = [
  [/mehnatga haq toʻlash/u, "labor_employment"],
  [/bazaviy hisoblash miqdor/u, "budget_finance"],
];
const DECISION = /qaror|farmon|qonun|\b(?:pf|pq|vmq)-?\d|постановлен|указ|закон|decree|\blaw\b|resolution|decision/u;
const STATEMENT = /dedi|aytdi|bayonot|xabar berdi|maʼlum qildi|taʼkidladi|eʼlon qildi|bildirdi|сказал|заявил|сообщил|объявил|рассказал|\b(?:said|told|announced|stated|reported)\b/u;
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
  if (STATEMENT.test(text)) return "official_statement";
  if (DECISION.test(text)) return "official_decision";
  if (actor && /\d/u.test(text)) return "official_statistic";
  return "event";
}

// Closed forms only. A question mark or a phrase like "I think" must not hide a factual assertion.
const QUESTION = /^(?:bu (?:rost|toʻgʻri)mi|rostmi|(?:siz )?nima deb oʻylaysiz|qachon|nega|это (?:правда|верно)|что вы думаете|когда|почему|is (?:this|that|it) true|what do you think|when|why)\s*[?？]+$/u;
const OPINION = /^(?:(?:menimcha,? )?bu (?:juda )?(?:yaxshi|yomon|ajoyib|zoʻr)|(?:я думаю,? )?это (?:очень )?(?:хорошо|плохо|здорово)|(?:i think )?(?:this|that|it) is (?:very )?(?:good|bad|great|amazing|awful))[.!]*$/u;

function classifyKind(value: string): ClaimKind {
  const lower = value.toLowerCase().trim();
  const latin = normalizeApostrophes(cyrillicToLatin1995(lower));
  if (QUESTION.test(lower) || QUESTION.test(latin)) return "QUESTION";
  if (OPINION.test(lower) || OPINION.test(latin)) return "OPINION";
  return "FACTUAL";
}

// A joint subject ("presidents of Uzbekistan and Russia") cannot be
// attributed to just one office. A destination or currency is different.
export function placesIn(text: string) {
  const places = new Set<string>();
  let previous: { code: string; end: number } | undefined;
  let coordinated = false;
  for (const word of keyedWords(text)) {
    const hint = countryHint(word);
    if (!hint) continue;
    places.add(hint.code);
    if (previous && previous.code !== hint.code &&
        /^(?:,|,?\s*(?:va|hamda|ва|ҳамда|и|and|&|\/))$/iu.test(text.slice(previous.end, word.start).trim())) {
      coordinated = true;
    }
    previous = {code: hint.code, end: word.end};
  }
  return { places, coordinated };
}

// A candidate match never supplies authority. Do not let a second actor or a job title become the speaker.
function candidate(prepared: PreparedText, start: number, end: number, language: VerifyLanguage, date: string): ClaimResultV5 {
  const [from, to] = toOriginalSpan(prepared, start, end);
  const displayQuote = prepared.text.slice(start, end);
  const quote = prepared.original.slice(from, to);
  const detected = detectTextLanguage(displayQuote);
  const { asOf, ambiguous } = claimDay(displayQuote);
  const mentions = findRegistryAliases(displayQuote, { asOf: asOf ?? date, reviewDate: date });
  const ids = new Set(mentions.filter(m => m.resolvesAttribution && m.registryId).map(m => m.registryId));
  const { places, coordinated } = placesIn(displayQuote);
  const actor = !ambiguous && !coordinated && ids.size === 1 && mentions.every(m => m.resolvesAttribution)
    ? [...ids][0] : null;
  const jurisdictions = mentions.length ? new Set(mentions.map(m => m.jurisdiction).filter(Boolean)) : places;
  const text = folded(displayQuote);
  const jurisdiction = !coordinated && jurisdictions.size === 1 && !mentions.some(m => m.ambiguous)
    ? [...jurisdictions][0]! : "UNKNOWN";
  const kind = classifyKind(displayQuote);
  const factual = kind === "FACTUAL";
  const claimType = factual ? category(text, mentions.length > 0) : "other";
  const topic = TOPICS.find(([pattern]) => pattern.test(text))?.[1] ??
    (claimType === "official_decision" ? "government_decisions" :
      AMOUNTS.find(([pattern]) => pattern.test(text))?.[1] ?? "general");
  return {
    id: "", quote, displayQuote, displayNotes: prepareDifference(quote, displayQuote),
    span: { start: from, end: to }, kind, claimType, topic, jurisdiction, language: detected === "unknown" ? language : detected,
    attributedTo: actor, retyped: false, route: !factual ? "none" : claimType === "official_decision" ? "decree" : "search",
    status: factual ? "NOT_CHECKED" : "OPINION", verdict: null, basis: null, scope: "claim", asOf, reasons: factual ? ["budget"] : [],
    evidence: [], correction: null,
  };
}

function prepareDifference(original: string, shown: string): ClaimResultV5["displayNotes"] {
  return original !== shown && /[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/u.test(original)
    ? ["hidden-characters"] : [];
}

// Require a finite predicate and an explicit subject on *both* sides. Keep the
// conjunction in the original span. Shared time, conditions and speech stay intact.
const JOIN = /\s+(?:va|ҳамда|hamda|ва|and|и)\s+/giu;
const SHARED = /[«»“”"?():]|\d{4}|(?<!\p{L})(?:agar|bugun|ertaga|kecha|balki|xabar|degan|goʻyo|if|today|tomorrow|yesterday|reports?|whether|allegedly|maybe|если|вчера|сегодня|завтра|якобы)(?!\p{L})/u;
const PREDICATE = /(?<!\p{L})(?:ochildi|yopildi|boshlandi|tugadi|oshdi|kamaydi|koʻpaydi|tushdi|kuchaydi|imzoladi|ochildilar|opened|closed|started|ended|rose|fell|increased|decreased|signed|открылись|закрылись|начались|завершились|выросли|снизились|повысились|упали|подписал)(?!\p{L})/u;
function separateClauses(text: string, span: SentenceSpan): SentenceSpan[] {
  const value = text.slice(span.start, span.end);
  const joins = [...value.matchAll(JOIN)];
  if (joins.length !== 1) return [span];
  const foldedText = folded(value);
  if (SHARED.test(foldedText) || STATEMENT.test(foldedText) ||
      (["uz", "ru", "en"] as const).some(lang => polarity(value, lang) !== "affirmative")) return [span];
  const [join] = joins;
  for (const clause of [value.slice(0, join.index), value.slice(join.index + join[0].length)]) {
    const words = clause.trim().split(/\s+/u);
    if (words.length < 2 || !/^\p{L}/u.test(words[0]) ||
        /^(?:they|it|he|she|we|u|ular|он|они|она|это)$/iu.test(words[0]) ||
        !PREDICATE.test(folded(words.slice(1).join(" ")))) return [span];
  }
  const end = span.start + join.index;
  return [{ start: span.start, end }, { start: end + join[0].search(/\S/u), end: span.end }];
}

export function claimSpans(prepared: PreparedText) {
  return segmentText(prepared.text).segments.filter(s => {
    const value = prepared.text.slice(s.start, s.end);
    return /[\p{L}\p{N}]/u.test(value) && !isFiller(value);
  }).flatMap(span => separateClauses(prepared.text, span));
}

export function selectClaims(prepared: PreparedText, date: string, budget: ProfileBudget,
  spans: readonly SentenceSpan[] = claimSpans(prepared)) {
  const language = detectTextLanguage(prepared.text);
  // Inspect every span for priority, including a warning at the end of a long post.
  let factCount = 0;
  const ordered = spans.map(({ start, end }) => {
    const claim = candidate(prepared, start, end, language, date);
    const priority = claim.kind === "FACTUAL" ? priorityOf(claim, factCount === 0) : 7;
    if (claim.kind === "FACTUAL") factCount++;
    return { claim, priority };
  }).sort((a, b) => a.priority - b.priority || a.claim.span.start - b.claim.span.start);
  const claims = ordered.slice(0, MAX_CLAIMS).map(x => x.claim);
  const size = Math.min(budget.maxClaims, claims.length, factCount);
  const selected = claims.slice(0, size);
  claims.sort((a, b) => a.span.start - b.span.start).forEach((c, i) => { c.id = "c" + (i + 1); });
  return { language, claims, selected, omitted: Math.max(0, factCount - MAX_CLAIMS) };
}
