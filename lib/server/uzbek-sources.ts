// Official government and ministry pages and local news for Uzbekistan. These
// are ranking preferences (Tavily "prefer" mode, which still searches the wider
// web), never a list of trusted or true sources. Do not add all of t.me: a
// channel name alone does not establish official ownership.
export const UZBEK_PREFERRED_DOMAINS = [
  "president.uz",
  "gov.uz",
  "lex.uz",
  "kun.uz",
  "daryo.uz",
  "cbu.uz",
  "stat.uz",
] as const;

/** Uzbek searches (Latin or Cyrillic text, or the Uzbek interface) prefer local sites. */
export function prefersUzbekSources(searchLanguage: string | undefined) {
  return (searchLanguage ?? "uz") === "uz";
}

/**
 * Tells the fact-checking model how the search was ranked, so a preferred site
 * is never read as proof and a global claim is not pulled into a local context.
 */
export const UZBEK_SOURCE_GUIDANCE =
  "The search favoured Uzbek official and news sites (president.uz, gov.uz including ministry pages, lex.uz, kun.uz, daryo.uz, cbu.uz, stat.uz) while also searching the wider web. This is a retrieval preference, not proof of truth: judge every source on its content, date and accountability; a preferred site must not override better, more recent or independent evidence; and do not force a claim about another country or a global subject into an Uzbekistan context.";
