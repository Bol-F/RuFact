// Trust anchors pinned in code (ALGORITHM.md §16.6). The owner approves this constant in PR review; it does
// not wait for the D5 registry review. R4a names gov.uz, president.uz and lex.uz as mutually confirming
// anchors that must be pinned by hand. A snapshot test makes every change visible in the diff.

import type { RegistryClaimType } from "./types";

export interface RegistryAnchor {
  /** Lower-case host without www. */
  readonly host: string;
  readonly registryId: string;
  /** Status inside the anchor's scope. */
  readonly standing: "primary" | "official";
  /** Claim types the standing applies to; empty for a platform anchor that never gives primary. */
  readonly claimTypes: readonly RegistryClaimType[];
  /** "UZ*": UZ and every UZ-xx region. */
  readonly jurisdiction: "UZ*";
  /** "all" or the topics the anchor covers. */
  readonly topics: "all";
  /** How the anchor is read: Tavily Extract, the CBU rates API, or only as a found document link. */
  readonly access: "extract" | "rates-api" | "document-link";
  /** Only inside this route (the CBU anchor is primary only in route "cbu"); null: every route. */
  readonly route: "cbu" | null;
  /** Flag that upgrades the access (lex.uz pages are read only when VERIFY_LEX_EXTRACT_ENABLED=true). */
  readonly flag: "VERIFY_LEX_EXTRACT_ENABLED" | null;
  /** Reason code while the flag is off. */
  readonly reasonWhileFlagOff: "document-found-not-read" | null;
  readonly note: string;
}

export const REGISTRY_ANCHORS: readonly RegistryAnchor[] = Object.freeze([
  Object.freeze({
    host: "president.uz",
    registryId: "uz.president",
    standing: "primary",
    claimTypes: Object.freeze(["official_decision", "official_statement"] as const),
    jurisdiction: "UZ*",
    topics: "all",
    access: "extract",
    route: null,
    flag: null,
    reasonWhileFlagOff: null,
    note: "Presidential decrees, resolutions and statements; read through Tavily Extract.",
  }),
  Object.freeze({
    host: "lex.uz",
    registryId: "uz.lex",
    standing: "primary",
    claimTypes: Object.freeze(["official_decision"] as const),
    jurisdiction: "UZ*",
    topics: "all",
    access: "document-link",
    route: null,
    flag: "VERIFY_LEX_EXTRACT_ENABLED",
    reasonWhileFlagOff: "document-found-not-read",
    note: "National legislation database. While VERIFY_LEX_EXTRACT_ENABLED=false only 'document found' is shown.",
  }),
  Object.freeze({
    host: "cbu.uz",
    registryId: "uz.cbu",
    standing: "primary",
    claimTypes: Object.freeze(["official_statistic"] as const),
    jurisdiction: "UZ*",
    topics: "all",
    access: "rates-api",
    route: "cbu",
    flag: null,
    reasonWhileFlagOff: null,
    note: "Official exchange rates from https://cbu.uz/uz/arkhiv-kursov-valyut/json/; primary only in route cbu.",
  }),
  Object.freeze({
    host: "gov.uz",
    registryId: "uz.gov",
    standing: "official",
    claimTypes: Object.freeze([] as const),
    jurisdiction: "UZ*",
    topics: "all",
    access: "extract",
    route: null,
    flag: null,
    reasonWhileFlagOff: null,
    note:
      "Confirms that gov.uz/<slug> is the state platform (Cabinet of Ministers resolution No. 54 of " +
      "31.01.2025, https://lex.uz/docs/-7354510). Which body stands behind a slug comes from the registry, " +
      "so the status is official, never primary.",
  }),
]);

export function anchorForHost(host: string): RegistryAnchor | null {
  const normalized = host.toLowerCase().replace(/^www\./u, "");
  return REGISTRY_ANCHORS.find((anchor) => anchor.host === normalized) ?? null;
}
