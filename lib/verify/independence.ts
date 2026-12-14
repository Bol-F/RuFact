import { looseKey, strictKey } from "./uz-script.ts";

interface Origin {
  url: string;
  quote: string;
  group: string | null;
  publisher?: string | null;
  primaryUrl?: string;
  attributedTo?: string | null;
  attributedGroups?: readonly string[];
  pageText?: string;
}

function normalized(text: string) {
  return looseKey(strictKey(text)).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function canonical(url: string) {
  const parsed = new URL(url);
  return parsed.hostname.replace(/^www\./u, "") + parsed.pathname.replace(/\/+$/u, "");
}

function shingles(words: string[], width: number) {
  const set = new Set<string>();
  for (let i = 0; i + width <= words.length; i++) set.add(words.slice(i, i + width).join(" "));
  return set;
}

function related(a: Set<string>, b: Set<string>, page = false) {
  if (Math.min(a.size, b.size) < (page ? 1 : 3)) return false;
  let common = 0;
  for (const piece of a) if (b.has(piece)) common++;
  return common >= (a.size + b.size - common) * 0.5 ||
    (page && common >= 8 && common >= 0.5 * Math.min(a.size, b.size));
}

// Every signal can merge origins. No heuristic can split a known common publisher.
// The input consists of the small set of validated deciding citations for one claim.
export function originGroups(sources: readonly Origin[]): string[] {
  const parents = sources.map((_, i) => i);
  const root = (i: number): number => parents[i] === i ? i : (parents[i] = root(parents[i]));
  const seen = new Map<string, number>();
  // Separate quotations from syndicated articles can look unrelated. Check short
  // copies, embedded articles and uninterrupted 25-word runs in bounded page text.
  const parts = sources.map(s => shingles(normalized(s.quote).split(" "), 4));
  const fingerprints = new Map<number, { article: Set<string>; runs: Set<string> }>();
  function fingerprint(i: number) {
    const cached = fingerprints.get(i);
    if (cached) return cached;
    const words = normalized(sources[i].pageText?.slice(0, 20_000) ?? "").split(" ");
    const value = { article: shingles(words, 8), runs: shingles(words, 25) };
    fingerprints.set(i, value);
    return value;
  }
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
    for (const group of source.attributedGroups ?? []) keys.push("group:" + group);
    for (const key of keys) {
      const first = seen.get(key);
      if (first !== undefined) parents[root(i)] = root(first);
      else seen.set(key, i);
    }
    for (let j = 0; j < i; j++) {
      if (root(i) === root(j)) continue;
      const a = fingerprint(i), b = fingerprint(j);
      if (related(parts[i], parts[j]) || related(a.article, b.article, true) ||
          [...a.runs].some(piece => b.runs.has(piece))) parents[root(i)] = root(j);
    }
  }
  return sources.map((_, i) => "origin-" + (root(i) + 1));
}
