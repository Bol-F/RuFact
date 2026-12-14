import "./helpers/no-network.mjs";
import { buildRegistry, readRegistrySources } from "../../scripts/build-registry.mjs";

const drafts = readRegistrySources();
export const today = "2026-12-16";
export const healthClaim = {
  claimType: "official_statement", topic: "health", jurisdiction: "UZ", attributedTo: "uz.ssv", referenceDate: today,
};

// In-memory fixtures only. No real record is approved and no network access is involved.
export function reviewedDraft(id = "uz.ssv") {
  const copy = structuredClone(drafts.find((source) => source.raw.id === id));
  copy.raw.review = {
    status: "reviewed", reviewers: ["Fixture reviewer A", "Fixture reviewer B"],
    reviewed_at: "2026-12-15", expires_at: "2027-01-01",
    evidence: [{ url: "https://review.example/ownership", retrieved_at: "2026-12-14", note: "Synthetic test" }],
  };
  return copy;
}

export function compiled(...sources) {
  return buildRegistry(sources).entries;
}
