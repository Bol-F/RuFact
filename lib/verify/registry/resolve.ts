// URL -> registry entry (ALGORITHM.md §16.4, R4b §4.1). Pure: the caller passes the entries.
//
// - WHATWG parsing; evidence URLs must be https; URLs with credentials or an explicit port never match.
// - The host is compared in lower-case ASCII (punycode) without one leading "www.".
// - Query and fragment never take part: evil.example/?u=https://gov.uz/... matches nothing.
// - Candidates: host + path prefix on a segment boundary (scoped) > exact host > parent domain of a channel
//   with includeSubdomains. The most specific wins; a tie between two entries matches nothing.
// - No suffix matching: parliament.gov.uz, my.gov.uz and api-portal.gov.uz are other hosts.
// - Only domain channels resolve URLs; unverified channels are skipped; legacy domains give context only.

import type { ChannelVerification, RegistryEntry } from "./types";

export type ResolveMatch = "scoped" | "exact" | "parent";

export interface ResolvedSource {
  readonly registryId: string;
  readonly channelIndex: number;
  readonly match: ResolveMatch;
  readonly verification: ChannelVerification;
  /** The compared host: lower-case ASCII without a leading www. */
  readonly host: string;
}

export interface LegacyDomainMatch {
  readonly registryId: string;
  readonly standing: "context";
  readonly host: string;
}

export interface ParsedSourceUrl {
  readonly host: string;
  readonly pathname: string;
}

export interface ResolveOptions {
  /** Accept http: URLs too (never for evidence). Default false. */
  readonly allowHttp?: boolean;
}

/** Host and path of a source URL, or null when the URL can never match a registry channel. */
export function parseSourceUrl(url: string, options: ResolveOptions = {}): ParsedSourceUrl | null {
  // URL() normalizes an explicit default port, backslashes, and empty credentials away.
  // Treat those as invalid before comparing the host with a reviewed authority.
  if (typeof url !== "string" || !/^https?:\/\/[^@:/?#\\\s]+(?:[/?#]|$)/iu.test(url) ||
      /[\\\p{Cc}]/u.test(url)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const httpAllowed = options.allowHttp === true && parsed.protocol === "http:";
  if (parsed.protocol !== "https:" && !httpAllowed) return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  let host = parsed.hostname.toLowerCase();
  if (host.startsWith("www.")) host = host.slice(4);
  if (!host) return null;
  return { host, pathname: parsed.pathname || "/" };
}

/** Prefix match on a path segment boundary: /oz/samarqand matches /oz/samarqand/x, not /oz/samarqandshahar. */
export function pathHasPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

interface Candidate {
  readonly registryId: string;
  readonly channelIndex: number;
  readonly match: ResolveMatch;
  readonly score: number;
  readonly verification: ChannelVerification;
}

export interface RegistryResolver {
  resolveUrl(url: string, options?: ResolveOptions): ResolvedSource | null;
  resolveLegacyDomain(url: string, options?: ResolveOptions): LegacyDomainMatch | null;
}

export function createResolver(entries: readonly RegistryEntry[]): RegistryResolver {
  function candidatesFor(target: ParsedSourceUrl): Candidate[] {
    const found: Candidate[] = [];
    for (const entry of entries) {
      entry.channels.forEach((channel, channelIndex) => {
        if (channel.type !== "domain" || channel.verification === "unverified" || !channel.host) return;
        const base = { registryId: entry.id, channelIndex, verification: channel.verification };
        if (channel.pathPrefixes.length) {
          if (target.host !== channel.host) return;
          const longest = Math.max(
            -1,
            ...channel.pathPrefixes.filter((prefix) => pathHasPrefix(target.pathname, prefix)).map((p) => p.length),
          );
          if (longest >= 0) found.push({ ...base, match: "scoped", score: 3_000 + longest });
          return;
        }
        if (target.host === channel.host) {
          found.push({ ...base, match: "exact", score: 2_000 + channel.host.length });
        } else if (channel.includeSubdomains && target.host.endsWith(`.${channel.host}`)) {
          found.push({ ...base, match: "parent", score: 1_000 + channel.host.length });
        }
      });
    }
    return found;
  }

  return {
    resolveUrl(url, options = {}) {
      const target = parseSourceUrl(url, options);
      if (!target) return null;
      const candidates = candidatesFor(target);
      if (!candidates.length) return null;
      const top = Math.max(...candidates.map((candidate) => candidate.score));
      const best = candidates.filter((candidate) => candidate.score === top);
      if (new Set(best.map((candidate) => candidate.registryId)).size > 1) return null; // ambiguous
      const winner = best[0];
      return {
        registryId: winner.registryId,
        channelIndex: winner.channelIndex,
        match: winner.match,
        verification: winner.verification,
        host: target.host,
      };
    },
    resolveLegacyDomain(url, options = {}) {
      const target = parseSourceUrl(url, options);
      if (!target) return null;
      const owners = entries.filter((entry) => entry.legacyDomains.includes(target.host));
      if (owners.length !== 1) return null;
      return { registryId: owners[0].id, standing: "context", host: target.host };
    },
  };
}
