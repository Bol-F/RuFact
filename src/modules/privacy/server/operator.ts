import type { AppLocale } from "#src/shared/i18n/i18n.ts";

/** Who answers for the data, how to reach them, and in which country the database is. The privacy page shows all three. */
export interface PrivacyOperator {
  name: string;
  contact: { href: string; text: string };
  /** Two letters, such as "DE". */
  databaseCountry: string;
}

function contactOf(value: string): PrivacyOperator["contact"] | null {
  if (/^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[a-z]{2,24}$/iu.test(value)) return { href: `mailto:${value}`, text: value };
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return { href: url.href, text: `${url.host}${url.pathname === "/" ? "" : url.pathname}` };
  } catch { /* Not an address. */ }
  return null;
}

/**
 * Null while one of the settings is missing or malformed. Nobody is asked to agree to records then, because the question
 * would have to leave out who keeps them.
 */
export function privacyOperator(env: Record<string, string | undefined> = process.env): PrivacyOperator | null {
  const name = env.PRIVACY_OPERATOR?.trim() ?? "", country = env.PRIVACY_DATABASE_COUNTRY?.trim() ?? "";
  const contact = contactOf(env.PRIVACY_CONTACT?.trim() ?? "");
  if (!contact || name.length < 2 || name.length > 120 || /[\p{C}]/u.test(name) || !/^[A-Z]{2}$/u.test(country)) return null;
  return { name, contact, databaseCountry: country };
}

/** On the server, because browsers do not know the names of countries in every language of the site. */
export function countryNames(code: string): Record<AppLocale, string> {
  const name = (locale: string) => new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  return { uz: name("uz-Latn"), ru: name("ru"), en: name("en") };
}
