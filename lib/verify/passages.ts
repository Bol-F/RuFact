import type { ClaimResultV5 } from "./contract.ts";
import { strictKey } from "./uz-script.ts";

/** Lengths and claim spans are UTF-16. Do not cut through a supplementary character. */
export function safePrefix(text: string, limit: number) {
  if (text.length <= limit) return text;
  return text.slice(0, limit - Number(/[\uD800-\uDBFF]/u.test(text.charAt(limit - 1))));
}

const WINDOW = 6000;

// Keep one contiguous window. Never splice unrelated parts into what looks like a quotation.
// The evidence validator still receives the entire page, including denials outside this window.
export function relevantPassage(claim: ClaimResultV5, text: string) {
  if (text.length <= WINDOW) return text;
  const input = claim.displayQuote;
  const exact = text.indexOf(input);
  let center = 0;
  if (exact >= 0) {
    center = exact + Math.floor(input.length / 2);
  } else {
    const lang = claim.language === "unknown" ? "uz" : claim.language;
    const terms = (s: string) => new Set(strictKey(s, lang).match(/[\p{L}\p{M}]{3,}|\p{N}+/gu));
    const wanted = terms(input);
    let best = 0;
    // Overlapping blocks keep paragraphs that straddle a boundary in contention.
    for (let start = 0; start < text.length; start += 800) {
      const part = text.slice(start, start + 1600);
      let score = 0;
      for (const term of terms(part)) if (wanted.has(term)) score += /\p{N}/u.test(term) ? 2 : 1;
      if (score > best) {
        best = score;
        center = start + Math.floor(part.length / 2);
      }
    }
  }
  let start = Math.min(text.length - WINDOW, Math.max(0, center - WINDOW / 2));
  if (start && /[\uDC00-\uDFFF]/u.test(text.charAt(start))) start--;
  return safePrefix(text.slice(start), WINDOW);
}
