// Where to look for a claim is decided by what it is about, never by the language it is written in. An Uzbek text about
// the World Health Organization and a Russian text about the Tashkent metro need different sites, and the same claim
// needs the same sites in all three languages.
import { placesIn } from "#src/modules/sources/domain/entities-countries.ts";
import { extractNumbers } from "#src/modules/language/domain/extractors.ts";
import { findRegistryAliases } from "#src/modules/sources/domain/registry/index.ts";
import { UZBEK_PREFERRED_DOMAINS, WIDER_PREFERRED_DOMAINS } from "#src/modules/sources/domain/preferred-sources.ts";

/** "local": about Uzbekistan and no other country or world body. "wider": everything else, a subject without a place too. */
export type SubjectScope = "local" | "wider";

/** `today` only decides which of an institution's names were in use. */
export function subjectScope(text: string, today: string): SubjectScope {
  const countries = placesIn(text);
  for (const mention of findRegistryAliases(text, { asOf: today, reviewDate: today })) {
    if (mention.jurisdiction) countries.add(mention.jurisdiction.replace(/^UZ-.*$/u, "UZ"));
  }
  if ((["uz", "ru", "en"] as const).some(language => extractNumbers(text, language).some(number => number.unit === "UZS"))) countries.add("UZ");
  return countries.size === 1 && countries.has("UZ") ? "local" : "wider";
}

export interface EvidenceRoute {
  scope: SubjectScope;
  /** Sites the search ranks higher. It still reads the wider web. */
  preferredDomains: readonly string[];
}

export function evidenceRoute(text: string, today: string): EvidenceRoute {
  const scope = subjectScope(text, today);
  return { scope, preferredDomains: scope === "local" ? UZBEK_PREFERRED_DOMAINS : WIDER_PREFERRED_DOMAINS };
}
