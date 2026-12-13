// Normalised source registry (ALGORITHM.md §16.3) and its closed vocabularies. scripts/build-registry.mjs
// validates the YAML drafts against these lists and emits registry.generated.ts; nothing reads YAML at
// runtime.

import { calendarDate as isRegistryDate } from "../temporal.ts";
export { isRegistryDate };

export const REGISTRY_KINDS = [
  "president",
  "government",
  "ministry",
  "committee",
  "agency",
  "regulator",
  "parliament",
  "court",
  "portal",
  "soe",
  "hokimiyat",
  "state_media",
  "media",
  "fact_checker",
  "international",
] as const;
export type RegistryKind = (typeof REGISTRY_KINDS)[number];

/** State bodies: official only through linked-from-official channels (§16.5). */
export const STATE_BODY_KINDS = [
  "president",
  "government",
  "ministry",
  "committee",
  "agency",
  "regulator",
  "parliament",
  "court",
  "portal",
  "soe",
  "hokimiyat",
] as const satisfies readonly RegistryKind[];

/** Never primary: their authority list must be empty. */
export const NO_AUTHORITY_KINDS = ["media", "state_media", "fact_checker"] as const satisfies readonly RegistryKind[];

export const REGISTRY_TOPICS = [
  "exchange_rates",
  "monetary_policy",
  "banking",
  "legislation",
  "presidential_acts",
  "government_decisions",
  "taxes",
  "customs",
  "budget_finance",
  "statistics",
  "prices_inflation",
  "energy_fuel",
  "utilities",
  "transport",
  "metro_public_transport",
  "aviation",
  "railways",
  "education_school",
  "higher_education",
  "health",
  "pensions_social",
  "labor_employment",
  "migration",
  "internal_affairs_police",
  "emergencies_weather",
  "ecology",
  "agriculture",
  "water",
  "construction_housing",
  "digital_gov_services",
  "telecom_internet",
  "justice_courts",
  "elections",
  "foreign_affairs",
  "defense",
  "culture_sport",
  "tourism",
  "regional_government",
  "parliament",
  "anticorruption",
  "competition_consumer",
  "international",
] as const;
export type RegistryTopic = (typeof REGISTRY_TOPICS)[number];

export const REGISTRY_CLAIM_TYPES = [
  "official_decision",
  "official_statistic",
  "official_statement",
  "event",
  "quote",
  "scientific",
  "other",
] as const;
export type RegistryClaimType = (typeof REGISTRY_CLAIM_TYPES)[number];

export const CHANNEL_TYPES = ["domain", "api", "telegram"] as const;
export type ChannelType = (typeof CHANNEL_TYPES)[number];

export const CHANNEL_VERIFICATIONS = ["linked-from-official", "self-only", "unverified"] as const;
export type ChannelVerification = (typeof CHANNEL_VERIFICATIONS)[number];

/** R4b methods and the verification each one supports. */
export const CHANNEL_METHODS = {
  "official-directory": "linked-from-official",
  "link-from-official-site": "linked-from-official",
  "self-published": "self-only",
  "link-from-own-site": "self-only",
  "search-snippet-unverified": "unverified",
} as const satisfies Record<string, ChannelVerification>;
export type ChannelMethod = keyof typeof CHANNEL_METHODS;

/** Locales of the gov.uz platform: every scoped gov.uz site exists under each of them and without one. */
export const GOV_UZ_LOCALES = ["oz", "uz", "ru", "en", "qr"] as const;

export const REVIEW_STATUSES = ["unreviewed", "reviewed", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const MIN_REVIEWERS = 2;

export interface ReviewEvidence {
  readonly url: string;
  readonly retrievedAt: string;
  readonly note: string;
}

/** Review validity is [reviewedAt, expiresAt). Check it when evidence is used, even after a successful build. */
export interface RegistryReview {
  readonly status: ReviewStatus;
  readonly reviewers: readonly string[];
  readonly reviewedAt: string | null;
  readonly expiresAt: string | null;
  readonly evidence: readonly ReviewEvidence[];
}

export function isTelegramChannelId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value < 0 && value > -(2 ** 52);
}

/** Independence group of state bodies and state media (it only merges groups, §10.4). */
export const STATE_GROUP = "grp.uz-state";

export interface RegistryAuthority {
  readonly topic: RegistryTopic;
  readonly claimTypes: readonly RegistryClaimType[];
}

export interface RegistryChannel {
  readonly type: ChannelType;
  /** As written in the draft: a host with an optional path, an API URL, a @username or an invite link. */
  readonly value: string;
  /** Lower-case ASCII host without a leading www. (domain and api channels); null for telegram. */
  readonly host: string | null;
  /** Path prefixes matched on a segment boundary; empty means the whole host. */
  readonly pathPrefixes: readonly string[];
  readonly includeSubdomains: boolean;
  readonly verification: ChannelVerification;
  /** R4b method; null for R4a drafts, which do not record one. */
  readonly method: ChannelMethod | null;
  /** https only; null only on an unverified channel without evidence. */
  readonly evidenceUrl: string | null;
  /** YYYY-MM-DD. */
  readonly checkedAt: string;
  /** Telegram channel id (at most 52 significant bits) once a reviewer records it; never matched by username. */
  readonly telegramPeerId: number | null;
  readonly peerIdVerifiedAt: string | null;
}

export interface RegistryEntry {
  readonly id: string;
  readonly kind: RegistryKind;
  /** Display names; drafts leave some of them null. */
  readonly names: {
    readonly "uz-latn": string | null;
    readonly "uz-cyrl": string | null;
    readonly ru: string | null;
    readonly en: string | null;
  };
  /**
   * looseKey(strictKey(x)) of every name and alias (base tier). The keys of caseSensitiveAliases are here for the
   * build's collision check only: match names through registry/aliases.ts, which never matches an acronym on its
   * loose key (ЦБ and СБ share "sb").
   */
  readonly aliasKeys: readonly string[];
  /** keyboardKey(strictKey(x)) of every name and alias, minus keys shared with another entry. */
  readonly keyboardAliasKeys: readonly string[];
  readonly matchPolicy: {
    readonly bareNameMatching: boolean;
    /**
     * Names whose acronym words (WHO, ВОЗ, CBU, ЦБ, and ЦБ in «ЦБ РУз») match only when written in upper case,
     * letter by letter (surfaceKey), with no keyboard tier. Their other words match on the loose key.
     */
    readonly caseSensitiveAliases: readonly string[];
  };
  /** "UZ", "UZ-xx", "INT" or another ISO 3166-1 alpha-2 code. */
  readonly jurisdiction: string;
  /** Empty for media, state media and fact-checkers. */
  readonly authority: readonly RegistryAuthority[];
  /** Ranking hints only: never grants primary status. */
  readonly secondaryTopics: readonly RegistryTopic[];
  readonly channels: readonly RegistryChannel[];
  /** Hosts that once belonged to the body: context only. */
  readonly legacyDomains: readonly string[];
  /** Only merges independence groups. */
  readonly independenceGroup: string | null;
  readonly publisherKey: string | null;
  readonly validFrom: string | null;
  /** Last day the body existed (inclusive). */
  readonly validTo: string | null;
  readonly predecessors: readonly string[];
  readonly successors: readonly string[];
  readonly review: RegistryReview;
}

/** The compiler checks evidence URLs and review dates. Expiry is checked again on every use. */
export function isReviewCurrent(entry: Pick<RegistryEntry, "review">, today: string): boolean {
  const review = entry.review;
  return isRegistryDate(today) && review.status === "reviewed" &&
    isRegistryDate(review.reviewedAt) && isRegistryDate(review.expiresAt) &&
    review.reviewedAt <= today && today < review.expiresAt &&
    new Set(review.reviewers.map((name) => name.trim().toLowerCase()).filter(Boolean)).size >= MIN_REVIEWERS &&
    review.evidence.length > 0;
}

export function validOn(entry: Pick<RegistryEntry, "validFrom" | "validTo">, day: string): boolean {
  return isRegistryDate(day) && (!entry.validFrom || entry.validFrom <= day) && (!entry.validTo || day <= entry.validTo);
}
