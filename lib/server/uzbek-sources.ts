import { UZBEK_PREFERRED_DOMAINS } from "../uzbek-domains.ts";

// The list lives in lib/uzbek-domains.ts so the model page can show it without importing server code.
export { UZBEK_PREFERRED_DOMAINS };

/** International bodies and news agencies, for a subject that is not only about Uzbekistan. */
export const INTERNATIONAL_PREFERRED_DOMAINS = [
  "un.org",
  "who.int",
  "worldbank.org",
  "reuters.com",
  "apnews.com",
  "bbc.com",
] as const;

/** A subject that is not only about Uzbekistan: the Uzbek sites and the international ones. */
export const WIDER_PREFERRED_DOMAINS = [...UZBEK_PREFERRED_DOMAINS, ...INTERNATIONAL_PREFERRED_DOMAINS] as const;

/**
 * Tells the fact-checking model how the search was ranked, so a preferred site
 * is never read as proof and a global claim is not pulled into a local context.
 */
export const UZBEK_SOURCE_GUIDANCE =
  "The search favoured Uzbek official and news sites (president.uz, gov.uz including ministry pages, lex.uz, kun.uz, daryo.uz, cbu.uz, stat.uz) while also searching the wider web. This is a retrieval preference, not proof of truth: judge every source on its content, date and accountability; a preferred site must not override better, more recent or independent evidence; and do not force a claim about another country or a global subject into an Uzbekistan context.";

export const WIDER_SOURCE_GUIDANCE =
  "The search favoured Uzbek official and news sites (president.uz, gov.uz including ministry pages, lex.uz, kun.uz, daryo.uz, cbu.uz, stat.uz) and international organisations and news agencies (un.org, who.int, worldbank.org, reuters.com, apnews.com, bbc.com) while also searching the wider web. This is a retrieval preference, not proof of truth: judge every source on its content, date and accountability; a preferred site must not override better, more recent or independent evidence; and do not force a claim about another country or a global subject into an Uzbekistan context.";
