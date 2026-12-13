import { analysisText, looseKey } from "./uz-script.ts";

interface Origin {
  url: string;
  quote: string;
  group: string | null;
  publisher?: string | null;
  primaryUrl?: string;
  attributedTo?: string | null;
}

function normalized(text: string) {
  return looseKey(analysisText(text).text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function canonical(url: string) {
  const parsed = new URL(url);
  return parsed.hostname.replace(/^www\./u, "") + parsed.pathname.replace(/\/+$/u, "");
}

function shingles(quote: string) {
  const words = normalized(quote).split(" ");
  const set = new Set<string>();
  for (let i = 0; i + 4 <= words.length; i++) set.add(words.slice(i, i + 4).join(" "));
  return set;
}

function related(a: Set<string>, b: Set<string>) {
  if (a.size < 3 || b.size < 3) return false;
  let common = 0;
  for (const piece of a) if (b.has(piece)) common++;
  return common >= (a.size + b.size - common) * 0.5;
}

// Every signal can merge origins. No heuristic can split a known common publisher.
// The input consists of the small set of validated deciding citations for one claim.
export function originGroups(sources: readonly Origin[]): string[] {
  const parents = sources.map((_, i) => i);
  const root = (i: number): number => parents[i] === i ? i : (parents[i] = root(parents[i]));
  const seen = new Map<string, number>();
  const parts = sources.map(s => shingles(s.quote));
  for (const [i, source] of sources.entries()) {
    const u = new URL(source.url);
    const keys = [
      "group:" + (source.group ?? "unknown"),
      "host:" + u.hostname.replace(/^www\./u, ""),
      "url:" + canonical(source.url),
      "quote:" + normalized(source.quote),
    ];
    if (source.publisher) keys.push("publisher:" + source.publisher);
    if (source.primaryUrl) keys.push("url:" + canonical(source.primaryUrl));
    if (source.attributedTo) keys.push("origin:" + source.attributedTo);
    for (const key of keys) {
      const first = seen.get(key);
      if (first !== undefined) parents[root(i)] = root(first);
      else seen.set(key, i);
    }
    for (let j = 0; j < i; j++) if (related(parts[i], parts[j])) parents[root(i)] = root(j);
  }
  return sources.map((_, i) => "origin-" + (root(i) + 1));
}
