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

/** International bodies and news agencies, for a subject that is not only about Uzbekistan. */
export const INTERNATIONAL_PREFERRED_DOMAINS = [
  "un.org",
  "who.int",
  "worldbank.org",
  "reuters.com",
  "apnews.com",
  "bbc.com",
] as const;
