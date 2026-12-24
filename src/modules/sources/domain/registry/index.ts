// Registry entry point: the generated entries and the resolvers bound to them.

import { createAliasMatcher } from "./aliases.ts";
import type { AliasMatch, AliasMatcher, EntityOptions } from "./aliases.ts";
import { REGISTRY_ENTRIES, REGISTRY_VERSION } from "./registry.generated.ts";
import { createResolver } from "./resolve.ts";
import type { LegacyDomainMatch, RegistryResolver, ResolvedSource, ResolveOptions } from "./resolve.ts";
import type { RegistryEntry } from "./types.ts";

export { REGISTRY_ENTRIES, REGISTRY_VERSION };
export { REGISTRY_ANCHORS, anchorForHost } from "./anchors.ts";
export type { RegistryAnchor } from "./anchors.ts";
export { createAliasMatcher, isQualifiedAliasKey } from "./aliases.ts";
export type { AliasMatch, AliasMatcher, AliasTier, EntityOptions, EntityRelation } from "./aliases.ts";
export { createResolver, parseSourceUrl, pathHasPrefix } from "./resolve.ts";
export type { LegacyDomainMatch, ParsedSourceUrl, RegistryResolver, ResolvedSource, ResolveMatch, ResolveOptions } from "./resolve.ts";
export * from "./types.ts";

const entriesById: ReadonlyMap<string, RegistryEntry> = new Map(REGISTRY_ENTRIES.map((entry) => [entry.id, entry]));
let resolver: RegistryResolver | null = null;
let aliasMatcher: AliasMatcher | null = null;

export function getRegistryEntry(id: string): RegistryEntry | null {
  return entriesById.get(id) ?? null;
}

export function resolveSourceUrl(url: string, options?: ResolveOptions): ResolvedSource | null {
  resolver ??= createResolver(REGISTRY_ENTRIES);
  return resolver.resolveUrl(url, options);
}

export function resolveLegacyDomain(url: string, options?: ResolveOptions): LegacyDomainMatch | null {
  resolver ??= createResolver(REGISTRY_ENTRIES);
  return resolver.resolveLegacyDomain(url, options);
}

export function findRegistryAliases(text: string, options?: EntityOptions): AliasMatch[] {
  aliasMatcher ??= createAliasMatcher(REGISTRY_ENTRIES);
  return aliasMatcher(text, options);
}
