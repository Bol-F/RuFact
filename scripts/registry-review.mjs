// Offline operator tool. Never expose it as a bot command or an HTTP endpoint. It has no API
// credentials and never marks a record reviewed. Only repository reviewers can approve a pin.
//
// node --experimental-strip-types scripts/registry-review.mjs
// node --experimental-strip-types scripts/registry-review.mjs --candidate uz.ssv
// For --candidate, pipe only the forward_origin object from an authenticated channel forward
// on stdin. Check the handle independently on the institution's official website first.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isReviewCurrent } from "../lib/verify/authority.ts";
import { REGISTRY_ENTRIES } from "../lib/verify/registry/registry.generated.ts";
import { parseChannelForward } from "../lib/verify/telegram-origin.ts";
import { tashkentDate } from "../lib/verify/temporal.ts";

const PRIORITY = [
  "uz.president", "uz.gov", "uz.cbu", "uz.ssv", "uz.edu", "uz.iiv", "uz.fvv", "uz.minenergy",
  "uz.soliq", "uz.stat", "uz.tk.hokimiyat", "uz.lex", "uz.imv", "uz.adliya", "uz.mfa",
  "uz.prokuratura", "uz.supreme_court", "uz.senate", "uz.legislative_chamber", "uz.hydromet", "uz.uza",
];

export function reviewQueue(today, entries = REGISTRY_ENTRIES) {
  const priority = (id) => PRIORITY.includes(id) ? PRIORITY.indexOf(id) : PRIORITY.length;
  return entries
    .filter((entry) => entry.review.status !== "rejected")
    .map((entry) => {
      const current = isReviewCurrent(entry, today);
      const missingPins = entry.channels
        .filter((channel) => channel.type === "telegram" && channel.verification === "linked-from-official" &&
          channel.value.startsWith("@") && !channel.telegramPeerId)
        .map((channel) => channel.value);
      return { id: entry.id, reviewRequired: !current, missingPins };
    })
    .filter((item) => item.reviewRequired || item.missingPins.length)
    .sort((a, b) => priority(a.id) - priority(b.id) || a.id.localeCompare(b.id));
}

/** A proposal only. The two reviewers must check the channel, retain public ownership evidence
 * in the YAML and renew the review. No post text, names, user identifiers or payloads leave stdin. */
export function pinCandidate(id, origin, today, entries = REGISTRY_ENTRIES) {
  const entry = entries.find((candidate) => candidate.id === id);
  const post = parseChannelForward(origin, today);
  if (!entry || entry.review.status === "rejected" || !post?.handle) return null;
  const channel = entry.channels.find((item) => item.type === "telegram" &&
    item.verification === "linked-from-official" && item.value.toLowerCase() === post.handle);
  if (!channel || (channel.telegramPeerId !== null && channel.telegramPeerId !== post.peerId)) return null;
  if (entries.some((other) => other.channels.some((item) => item !== channel && item.telegramPeerId === post.peerId))) {
    return null;
  }
  return {
    registryId: id, handle: channel.value, requiresReview: true,
    proposal: { telegram_peer_id: post.peerId, peer_id_verified_at: today },
  };
}

async function run(args) {
  const today = tashkentDate(Date.now());
  if (!args.length) {
    console.log(JSON.stringify(reviewQueue(today), null, 2));
    return;
  }
  if (args.length !== 2 || args[0] !== "--candidate" || process.stdin.isTTY) {
    throw new Error("Expected --candidate ID with a forward_origin object on stdin.");
  }
  let input = "";
  for await (const chunk of process.stdin) {
    if (input.length + chunk.length > 4096) throw new Error("Oversized input.");
    input += chunk.toString("utf8");
  }
  const candidate = pinCandidate(args[1], JSON.parse(input), today);
  if (!candidate) throw new Error("Mismatched channel metadata.");
  console.log(JSON.stringify(candidate, null, 2));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch(() => {
    // JSON.parse errors may embed user input. Do not print exception details.
    console.error("Unable to propose a pin. Check --candidate ID and the authenticated channel metadata on stdin.");
    process.exitCode = 1;
  });
}
