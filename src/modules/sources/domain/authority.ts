// Website identity is a search hint. Authority is a separate decision for each claim.
// No model field or runtime flag can bypass a human review or expand a pinned host's scope.
import type { ClaimType, Standing } from "#src/modules/verification/domain/contract.ts";
import { anchorForHost } from "./registry/anchors.ts";
import { REGISTRY_ENTRIES } from "./registry/registry.generated.ts";
import { createResolver, parseSourceUrl } from "./registry/resolve.ts";
import { isRegistryDate, isReviewCurrent, validOn, STATE_BODY_KINDS, STATE_GROUP } from "./registry/types.ts";
import type { RegistryChannel, RegistryEntry, RegistryKind } from "./registry/types.ts";
export { isReviewCurrent, validOn };

export interface AuthorityClaim {
  claimType: ClaimType;
  topic: string;
  jurisdiction: string;
  /** Resolved by code, never a raw model-supplied speaker. */
  attributedTo: string | null;
  /** Current verification day in Tashkent, even for a historical claim. */
  referenceDate: string;
  claimDate?: string | null;
  route?: string;
}

export interface AuthorityOptions {
  provenance?: "page" | "api" | "snippet";
  lexExtractEnabled?: boolean;
  /** Trusted, compiled registry for offline evaluation. Never sourced from a request. */
  entries?: readonly RegistryEntry[];
}

export interface SourceAuthority {
  standing: Standing;
  registryId: string | null;
  group: string | null;
  scope: "claim" | "statement-made";
  reason: string;
}

const STATE_BODIES = new Set<RegistryKind>(STATE_BODY_KINDS);
const UZ = /^UZ(?:-[A-Z]{2})?$/u;
const RATE_PATH = /^\/uz\/arkhiv-kursov-valyut\/json\/[A-Z]{3}\/(\d{4}-\d{2}-\d{2})\/$/u;
const LEX_DOCUMENT = /^\/(?:(?:uz|ru|en|oz)\/)?(?:docs|acts)\/-?\d+\/?$/u;

export function contextOnly(reason: string, registryId: string | null = null): SourceAuthority {
  return { standing: "context", registryId, group: null, scope: "claim", reason };
}

function statement(claim: AuthorityClaim) {
  return claim.claimType === "official_statement" || claim.claimType === "quote";
}

function speakerMatches(claim: AuthorityClaim, id: string) {
  if (statement(claim)) return claim.attributedTo === id;
  return claim.attributedTo === null || claim.attributedTo === id;
}

function authorized(claim: AuthorityClaim, entry: RegistryEntry, reason: string): SourceAuthority {
  return {
    standing: "primary",
    registryId: entry.id,
    group: STATE_BODIES.has(entry.kind) ? STATE_GROUP : entry.independenceGroup ?? `grp.${entry.id}`,
    scope: statement(claim) ? "statement-made" : "claim",
    reason,
  };
}

/** Shared policy for reviewed websites and verified forwards. The caller resolves the channel first. */
export function assessReviewedChannel(
  entry: RegistryEntry,
  channel: RegistryChannel,
  claim: AuthorityClaim,
): SourceAuthority {
  const id = entry.id;
  if (!isReviewCurrent(entry, claim.referenceDate)) return contextOnly("review-required", id);
  if (!validOn(entry, claim.claimDate ?? claim.referenceDate)) return contextOnly("outside-validity", id);
  if (channel.verification === "unverified" || !entry.review.reviewedAt || channel.checkedAt > entry.review.reviewedAt) {
    return contextOnly("channel-unverified", id);
  }
  if (entry.kind === "fact_checker") {
    return { ...contextOnly("related-check", id), standing: "related-check" };
  }
  if (entry.kind === "media" || entry.kind === "state_media") {
    const group = entry.kind === "state_media" ? STATE_GROUP : entry.independenceGroup;
    return { standing: "secondary", group, registryId: id, scope: statement(claim) ? "statement-made" : "claim", reason: "media" };
  }
  if (channel.verification !== "linked-from-official") return contextOnly("channel-unverified", id);
  if (!speakerMatches(claim, id)) return contextOnly("different-actor", id);
  if (entry.jurisdiction !== claim.jurisdiction &&
      !(entry.jurisdiction === "UZ" && UZ.test(claim.jurisdiction) && STATE_BODIES.has(entry.kind))) {
    return contextOnly("outside-jurisdiction", id);
  }
  const inScope = entry.authority.some((permission) =>
    permission.topic === claim.topic && (permission.claimTypes.includes(claim.claimType) ||
      (claim.claimType === "quote" && permission.claimTypes.includes("official_statement"))));
  return inScope ? authorized(claim, entry, "reviewed-channel") : contextOnly("outside-topic", id);
}

/**
 * A source must be read before its authority is usable. A discovered URL or snippet is context only.
 * Pinned hosts are exceptions for specific routes and claim types, independent of draft registry metadata.
 */
export function assessSource(url: string, claim: AuthorityClaim, options: AuthorityOptions = {}): SourceAuthority {
  const parsed = parseSourceUrl(url);
  if (!parsed) return contextOnly("invalid-url");
  const entries = options.entries ?? REGISTRY_ENTRIES;
  const resolver = createResolver(entries);
  const source = resolver.resolveUrl(url);
  if (!source) return contextOnly("unknown-source", resolver.resolveLegacyDomain(url)?.registryId);
  const entry = entries.find((item) => item.id === source.registryId);
  if (!entry || entry.review.status === "rejected") return contextOnly("rejected-source");
  const id = entry.id;
  const date = claim.claimDate ?? claim.referenceDate;
  if (!isRegistryDate(claim.referenceDate) || !validOn(entry, date)) return contextOnly("outside-validity", id);
  const provenance = options.provenance ?? "page";
  if (provenance === "snippet") return contextOnly("page-not-read", id);

  const anchor = anchorForHost(parsed.host);
  if (anchor?.registryId === id) {
    const type = claim.claimType === "quote" ? "official_statement" : claim.claimType;
    if (anchor.standing !== "primary" || !UZ.test(claim.jurisdiction)) return contextOnly("outside-anchor", id);
    if (anchor.access === "document-link") {
      // The legal archive publishes documents for multiple bodies. The verifying pipeline must also
      // match the act number and responsible body inside the document itself.
      if (!options.lexExtractEnabled || provenance !== "page" || !LEX_DOCUMENT.test(parsed.pathname)) {
        return contextOnly("document-found-not-read", id);
      }
    } else if (!speakerMatches(claim, id)) {
      return contextOnly("different-actor", id);
    }
    if (provenance === "api" || claim.route === "cbu") {
      const requestedDay = RATE_PATH.exec(parsed.pathname)?.[1];
      if (anchor.route !== "cbu" || claim.route !== "cbu" || provenance !== "api" ||
          type !== "official_statistic" || claim.topic !== "exchange_rates" || requestedDay !== date) {
        return contextOnly("outside-rates-api", id);
      }
      return authorized(claim, entry, "pinned-rates-api");
    }
    if (anchor.access === "extract" && type === "official_decision" && !claim.attributedTo &&
        !["presidential_acts", "legislation"].includes(claim.topic)) {
      return contextOnly("unknown-actor", id);
    }
    if (!anchor.route && anchor.claimTypes.includes(type)) return authorized(claim, entry, "pinned-document");
  }
  if (provenance !== "page" || claim.route === "cbu") return contextOnly("outside-rates-api", id);
  return assessReviewedChannel(entry, entry.channels[source.channelIndex], claim);
}
