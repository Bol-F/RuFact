import { UZBEK_PREFERRED_DOMAINS } from "../uzbek-domains.ts";

// The list lives in lib/uzbek-domains.ts so the model page can show it without importing server code.
export { UZBEK_PREFERRED_DOMAINS };

/** Uzbek searches (Latin or Cyrillic text, or the Uzbek interface) prefer local sites. */
export function prefersUzbekSources(searchLanguage: string | undefined) {
  return (searchLanguage ?? "uz") === "uz";
}

/** International bodies and news agencies that Russian and English searches also prefer. */
export const INTERNATIONAL_PREFERRED_DOMAINS = [
  "un.org",
  "who.int",
  "worldbank.org",
  "reuters.com",
  "apnews.com",
  "bbc.com",
] as const;

/** Russian and English searches prefer the Uzbek sites and the international ones. */
export const RU_EN_PREFERRED_DOMAINS = [...UZBEK_PREFERRED_DOMAINS, ...INTERNATIONAL_PREFERRED_DOMAINS] as const;

/** The one place that decides which sites a search ranks higher. */
export function preferredSourceDomains(searchLanguage: string | undefined) {
  return prefersUzbekSources(searchLanguage) ? UZBEK_PREFERRED_DOMAINS : RU_EN_PREFERRED_DOMAINS;
}

/**
 * Tells the fact-checking model how the search was ranked, so a preferred site
 * is never read as proof and a global claim is not pulled into a local context.
 */
export const UZBEK_SOURCE_GUIDANCE =
  "The search favoured Uzbek official and news sites (president.uz, gov.uz including ministry pages, lex.uz, kun.uz, daryo.uz, cbu.uz, stat.uz) while also searching the wider web. This is a retrieval preference, not proof of truth: judge every source on its content, date and accountability; a preferred site must not override better, more recent or independent evidence; and do not force a claim about another country or a global subject into an Uzbekistan context.";

export const RU_EN_SOURCE_GUIDANCE =
  "The search favoured Uzbek official and news sites (president.uz, gov.uz including ministry pages, lex.uz, kun.uz, daryo.uz, cbu.uz, stat.uz) and international organisations and news agencies (un.org, who.int, worldbank.org, reuters.com, apnews.com, bbc.com) while also searching the wider web. This is a retrieval preference, not proof of truth: judge every source on its content, date and accountability; a preferred site must not override better, more recent or independent evidence; and do not force a claim about another country or a global subject into an Uzbekistan context.";
