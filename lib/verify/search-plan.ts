import type { ClaimResultV5, VerificationQuery } from "./contract.ts";
import { isReviewCurrent, validOn } from "./authority.ts";
import { getRegistryEntry, REGISTRY_ENTRIES } from "./registry/index.ts";
import { safePrefix } from "./passages.ts";

export function officialQuery(claim: ClaimResultV5, today: string) {
  const entries = claim.attributedTo ? [getRegistryEntry(claim.attributedTo)] : REGISTRY_ENTRIES.filter(entry =>
    entry.authority.some(a => a.topic === claim.topic && a.claimTypes.includes(claim.claimType)));
  const official = new Set<string>(), hints = new Set<string>();
  if (claim.jurisdiction.startsWith("UZ") && claim.route === "decree") {
    if (!claim.attributedTo || claim.attributedTo === "uz.president") official.add("president.uz");
    official.add("lex.uz");
    official.add("gov.uz");
  }
  for (const entry of entries) {
    if (!entry || !validOn(entry, claim.asOf ?? today) ||
        (entry.jurisdiction !== claim.jurisdiction && !(entry.jurisdiction === "UZ" && claim.jurisdiction.startsWith("UZ-")))) continue;
    for (const channel of entry.channels) {
      if (channel.type !== "domain" || channel.verification === "unverified" || !channel.host) continue;
      if (channel.verification === "linked-from-official" &&
          (isReviewCurrent(entry, today) || entry.id === "uz.president" && channel.host === "president.uz")) {
        official.add(channel.host);
      } else hints.add(channel.host);
    }
  }
  const domains = official.size ? [...official].slice(0, 10) : [...hints].slice(0, 20);
  const query: VerificationQuery = { claimId: claim.id, text: safePrefix(claim.displayQuote, 600),
    mode: official.size ? "restrict" : hints.size ? "prefer" : "none", round: "R1" };
  return { domains, query };
}
