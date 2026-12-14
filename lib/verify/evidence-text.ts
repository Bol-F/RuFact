import type { ClaimEvidenceV5, UnverifiedReason } from "./contract.ts";
import { extractNumbers, extractUzDates, negationFlags, polarity, roundingConsistent } from "./extractors.ts";
import { isFiller } from "./fillers.ts";
import { segmentText, type SentenceSpan } from "./segment.ts";
import { looseKey, strictKey, type Lang } from "./uz-script.ts";

// Keep operators, currency signs, quote marks and punctuation inside the sentence.
// A bag of numbers cannot tell "A < B" from "A > B", or a date from a subtraction.
export function sentenceKey(text: string, lang: Lang) {
  return strictKey(text, lang).trim().replace(/\s+/gu, " ").replace(/[.!]$/u, "");
}

function factualParts(text: string) {
  return segmentText(text).segments.map(s => text.slice(s.start, s.end))
    .filter(part => /[\p{L}\p{N}]/u.test(part) && !isFiller(part));
}

export function mergedPolarity(text: string, lang: Lang) {
  const values = new Set(factualParts(text).map(part => polarity(part, lang)));
  return values.size === 1 ? [...values][0] : "unclear";
}

export function denial(text: string) {
  // The surrounding denial may be in a different language from the quoted claim.
  return (["uz", "ru", "en"] as const).some(lang => negationFlags(text, lang).some(n => n.kind === "denial")) ||
    /(?<!\p{L})(?:yolgon|notogri|tasdiqlanma|haqiqatga mos emas|not true)/u.test(looseKey(strictKey(text))) ||
    /не соответствует действительности/iu.test(text);
}

const CONDITIONAL = /^(?:if|agar|агар|если|rumou?r|слух|mish-mish|миш-миш)(?!\p{L})/iu;

function numbersIn(text: string, lang: Lang) {
  return extractNumbers(text, lang).map(hit => hit.values.length === 1
    ? [hit.values[0], hit.unit ?? "", hit.relation ?? ""].join(":") : null);
}

// The same neutral words in a prediction, question or denial do not support the claim.
export function supportFailure(text: string, quote: string, lang: Lang): UnverifiedReason | null {
  const expected = factualParts(text);
  if (!expected.length) return "insufficient-coverage";
  const actual = factualParts(quote);
  const numbers = numbersIn(quote, lang);
  if (numbersIn(text, lang).some((n, i) => n === null || n !== numbers[i])) return "number-not-in-evidence";
  if (lang === "uz") {
    const dates = extractUzDates(quote);
    if (extractUzDates(text).some((d, i) => d.value !== dates[i]?.value || d.relation !== dates[i]?.relation)) {
      return "date-not-in-evidence";
    }
  }
  if (denial(quote)) return "denial-veto";
  if (CONDITIONAL.test(quote.trim())) return "insufficient-coverage";
  if (actual.length !== expected.length || sentenceKey(text, lang) !== sentenceKey(quote, lang)) {
    return "insufficient-coverage";
  }
  for (const [i, part] of expected.entries()) {
    const a = polarity(part, lang), b = polarity(actual[i], lang);
    if (a === "unclear" || b === "unclear" || a !== b) return "polarity-veto";
  }
  return null;
}

export function mismatch(text: string, quote: string, lang: Lang): ClaimEvidenceV5["mismatch"] {
  if (CONDITIONAL.test(text.trim()) || CONDITIONAL.test(quote.trim())) return null;
  if (factualParts(text).length !== 1 || factualParts(quote).length !== 1) return null;
  const a = polarity(text, lang), b = polarity(quote, lang);
  if (a === "unclear" || b === "unclear") return null;
  if (a === b) {
    // Two different negative statements can both hold, as can two rounded ranges.
    if (a !== "affirmative" || /[<>≥≤≈±~]/u.test(text + quote)) return null;
    const [left, other] = extractNumbers(text, lang), [right, extra] = extractNumbers(quote, lang);
    if (!left || !right || other || extra || left.relation || right.relation || !left.unit ||
        left.unit !== right.unit || left.values.length !== 1 || right.values.length !== 1 ||
        roundingConsistent(left.values[0], right.values[0]) ||
        roundingConsistent(right.values[0], left.values[0])) return null;
    const withoutNumber = (s: string, [start, end]: readonly [number, number]) =>
      sentenceKey(s.slice(0, start) + " # " + s.slice(end), lang);
    const subject = withoutNumber(text, left.span);
    return subject.length >= 5 && subject === withoutNumber(quote, right.span) ? "number" : null;
  }
  const affirmative = sentenceKey(a === "affirmative" ? text : quote, lang);
  const negative = a === "negated" ? text : quote;
  const markers = negationFlags(negative, lang).filter(n => n.kind === "particle" || n.kind === "verb");
  if (markers.length !== 1 || affirmative.length < 5) return null;
  const { kind, span: [start, end] } = markers[0];
  let replacement = " ";
  if (kind === "verb") {
    // Only the simple Uzbek past pair (imzoladi / imzolamadi) is reversible here.
    const verb = strictKey(negative.slice(start, end), lang);
    if (lang !== "uz" || !verb.endsWith("madi")) return null;
    replacement = verb.slice(0, -4) + "di";
  }
  return affirmative === sentenceKey(negative.slice(0, start) + replacement + negative.slice(end), lang)
    ? "polarity" : null;
}

// A model can quote a literal substring while excluding "not", a minus sign or a
// quotation's attribution. Validate the containing sentence independently.
function nearbyDenial(page: string, spans: readonly SentenceSpan[], first: number, last: number) {
  return [spans[first - 1], spans[last + 1]].some(s =>
    s && denial(page.slice(s.start, Math.min(s.start + 240, s.end))));
}

export function citationContext(page: string, spans: readonly SentenceSpan[], quote: string) {
  const offset = page.indexOf(quote);
  if (offset < 0 || page.indexOf(quote, offset + 1) !== -1) return null;
  const first = spans.findIndex(s => s.end > offset);
  const last = spans.findLastIndex(s => s.start < offset + quote.length);
  if (first < 0 || last < first || spans[last].end - spans[first].start > 2_000) return null;
  const sentence = page.slice(spans[first].start, spans[last].end);
  return { sentence, denied: denial(sentence) || nearbyDenial(page, spans, first, last) };
}

// Scan even uncited passages on eligible pages. An opposing sentence may prevent
// a decision but cannot independently generate a factual verdict.
export function conflictCheck(
  text: string, page: string, spans: readonly SentenceSpan[], lang: Lang, refuting: boolean,
): UnverifiedReason | null {
  const target = sentenceKey(text, lang);
  const template = target.replace(/\d+(?:[.,]\d+)?/gu, "#");
  // Bound expensive morphology on long pages, including repeated boilerplate.
  // Exhaustion is an abstention, never permission to overlook the remaining page.
  const words = (target.match(/\p{L}{3,}/gu) ?? []).slice(0, 8);
  const claimPolarity = polarity(text, lang);
  let remaining = 24;
  const checked = new Set<string>();
  for (const [i, s] of spans.entries()) {
    const part = page.slice(s.start, s.end);
    const key = sentenceKey(part, lang);
    if (refuting) {
      if (key === target) return "unreported-conflict";
      continue;
    }
    if (key === target) {
      if (--remaining < 0) return "insufficient-coverage";
      if (nearbyDenial(page, spans, i, i)) return "unreported-conflict";
      continue;
    }
    const literal = key.includes(target);
    if (!literal && template !== target && key.replace(/\d+(?:[.,]\d+)?/gu, "#").includes(template)) {
      return "unreported-conflict";
    }
    if (checked.has(key)) continue;
    // One verb may have acquired a negative suffix (imzoladi → imzolamadi).
    if (!literal && words.filter(word => key.includes(word)).length < Math.max(1, words.length - 1)) continue;
    if (--remaining < 0 || part.length > 2_000) return "insufficient-coverage";
    checked.add(key);
    if (denial(part) || mismatch(text, part, lang) ||
        (words.length >= 3 && polarity(part, lang) !== claimPolarity)) return "unreported-conflict";
  }
  return null;
}
