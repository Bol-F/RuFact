import { claimSpans } from "./claims.ts";
import { extractUzDates, polarity } from "./extractors.ts";
import type { SentenceSpan } from "./segment.ts";
import type { PreparedText } from "./text-prep.ts";
import { strictKey } from "./uz-script.ts";

// Let the model choose among precomputed boundaries only. There is no channel for generated
// numbers, search queries, authority, topic labels, confidence, or reclassification as opinion.
const JOIN = /\s+(?=(?:va|ва|ҳамда|hamda|and|и|lekin|лекин|but|но)\s)/giu;
const CONTEXT = /[«“"»”?!():=]|(?:https?|www)\b|\d{4}|(?<!\p{L})(?:if|unless|when|today|yesterday|tomorrow|according|said|claimed|reportedly|rumou?r|agar|bugun|kecha|ertaga|hozir|koʻra|dedi|aytdi|qildi|xabar|emish|если|сегодня|вчера|завтра|заявил|сказал|сообщил|якобы)(?!\p{L})/iu;
const DEPENDENT = /^(?:it|he|she|we|they|this|that|there|u|ular|bu|он|она|оно|они|это)(?!\p{L})/iu;

export function splitOptions(prepared: PreparedText) {
  const spans = claimSpans(prepared);
  const options: { span: SentenceSpan; at: number; left: string; right: string }[] = [];
  for (const span of spans) {
    const text = prepared.text.slice(span.start, span.end);
    if (text.length > 640 || text.length < 30) continue;
    const joins = [...text.matchAll(JOIN)];
    if (!joins.length || joins.length > 3 || CONTEXT.test(text) || CONTEXT.test(strictKey(text)) ||
        extractUzDates(text).length || (["uz", "en", "ru"] as const).some(l => polarity(text, l) !== "affirmative")) continue;
    for (const join of joins) {
      const at = join.index + join[0].length;
      const left = text.slice(0, join.index);
      const right = text.slice(at);
      const rest = right.replace(/^\S+\s+/u, "");
      if ([left, rest].some(p => !/^\p{L}/u.test(p) || DEPENDENT.test(p) || DEPENDENT.test(strictKey(p)) ||
          (p.match(/\p{L}[\p{L}\p{M}ʼʻ'’]*/gu)?.length ?? 0) < 3)) continue;
      options.push({ span, at: span.start + at, left, right });
      if (options.length === 6) return { spans, options };
    }
  }
  return { spans, options };
}

export function applySplits(plan: ReturnType<typeof splitOptions>, value: unknown) {
  if (!value || typeof value !== "object" || !("independent" in value) || Object.keys(value).length !== 1 ||
      !Array.isArray(value.independent) || value.independent.length > plan.options.length) return null;
  const chosen = new Map<SentenceSpan, SentenceSpan[]>();
  for (const id of value.independent) {
    const split = plan.options[id];
    if (!Number.isInteger(id) || !split || chosen.has(split.span)) return null;
    const { span, left, at } = split;
    // Retain conjunctions in the second quote. The only possible gap is whitespace.
    chosen.set(span, [{ start: span.start, end: span.start + left.length }, { start: at, end: span.end }]);
  }
  return plan.spans.flatMap(span => chosen.get(span) ?? [span]);
}
