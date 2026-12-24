// Operator tool. Never expose it as a bot command or an HTTP endpoint. It never marks a record reviewed. Only
// repository reviewers can approve a pin or an organization. Only --channel-id uses a credential: the bot's token from
// TELEGRAM_BOT_TOKEN, for one read-only getChat call. The token is never printed.
//
// npm run review:registry                                     the queue with the evidence gathered so far
// npm run review:registry -- --gather uz.lex                  read its official pages and print the evidence
// npm run review:registry -- --gather uz.lex --save           also keep it in data/review/registry/uz.lex.json
// npm run review:registry -- --gather uz.stat --page URL      read one more page of a registered official site
// npm run review:registry -- --channel-id uz.cbu              ask Telegram for the numeric ID of its linked channel
// node --experimental-strip-types scripts/registry-review.mjs --candidate uz.ssv
//
// --gather uses the network: at most four pages, one at a time, on registered official hosts. --channel-id asks
// Telegram's Bot API about the handles that the institution's own site links, and about no other.
// For --candidate, pipe only the forward_origin object from an authenticated channel forward
// on stdin. Check the handle independently on the institution's official website first.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isReviewCurrent } from "#src/modules/sources/domain/authority.ts";
import { REGISTRY_ENTRIES } from "#src/modules/sources/domain/registry/registry.generated.ts";
import { parseChannelForward } from "#src/modules/sources/domain/telegram-origin.ts";
import { isTelegramChannelId } from "#src/modules/sources/domain/registry/types.ts";
import { tashkentDate } from "#src/shared/dates.ts";
import { checkEvidence, EVIDENCE_DIR, EvidenceError, gatherEvidence, readEvidence } from "./registry-evidence.mjs";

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

/** Shows evidence beside each queued organization. Evidence never shortens the queue or changes a review status. */
export function queueWithEvidence(queue, records) {
  const byId = new Map(records.map((record) => [record.id, record]));
  return queue.map((item) => {
    const { id, ...evidence } = byId.get(item.id) ?? {};
    return { ...item, evidence: id ? evidence : "not gathered" };
  });
}

/** --gather ID [--page URL]... [--save] */
export function parseGather(args) {
  const options = { id: args[1], pages: [], save: false };
  if (args[0] !== "--gather" || !options.id || options.id.startsWith("-")) return null;
  for (let index = 2; index < args.length; index += 1) {
    if (args[index] === "--save") options.save = true;
    else if (args[index] === "--page" && args[index + 1]) options.pages.push(args[index += 1]);
    else return null;
  }
  return options;
}

/** A proposal only. The two reviewers must check the channel, retain public ownership evidence
 * in the YAML and renew the review. No post text, names, user identifiers or payloads leave stdin. */
export function pinCandidate(id, origin, today, entries = REGISTRY_ENTRIES) {
  return pinProposal(id, parseChannelForward(origin, today), today, entries);
}

function pinProposal(id, post, today, entries) {
  const entry = entries.find((candidate) => candidate.id === id);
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

/** Handles the institution's own site links and nobody has rejected. Another handle is never looked up. */
export function linkedHandles(id, entries = REGISTRY_ENTRIES) {
  const entry = entries.find((candidate) => candidate.id === id);
  return !entry || entry.review.status === "rejected" ? [] : entry.channels
    .filter((channel) => channel.type === "telegram" && channel.verification === "linked-from-official" && /^@[A-Za-z0-9_]{4,32}$/u.test(channel.value))
    .map((channel) => channel.value);
}

/** Telegram's answer about one public channel, as a proposal for the two reviewers. Null when it does not fit. */
export function channelIdCandidate(id, handle, body, today, entries = REGISTRY_ENTRIES) {
  const chat = body?.ok === true ? body.result : null;
  if (chat?.type !== "channel" || !isTelegramChannelId(chat.id) || typeof chat.username !== "string" ||
    `@${chat.username.toLowerCase()}` !== handle.toLowerCase()) return null;
  return pinProposal(id, { peerId: chat.id, handle: handle.toLowerCase() }, today, entries);
}

export async function lookUpChannels(id, { token, today, entries = REGISTRY_ENTRIES, fetchImpl = fetch }) {
  const handles = linkedHandles(id, entries);
  if (!handles.length) throw new EvidenceError("No Telegram channel linked from this organization's official site.");
  if (!/^\d{6,12}:[\w-]{30,60}$/u.test(token ?? "")) throw new EvidenceError("Set TELEGRAM_BOT_TOKEN for this command.");
  const proposals = [];
  for (const handle of handles) {
    let candidate = null;
    try {
      const response = await fetchImpl(`https://api.telegram.org/bot${token}/getChat`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: handle }),
        redirect: "error", signal: AbortSignal.timeout(8_000),
      });
      candidate = channelIdCandidate(id, handle, JSON.parse((await response.text()).slice(0, 64_000)), today, entries);
    } catch {
      // The address holds the token, and an error may hold the address: nothing of it is passed on.
    }
    proposals.push(candidate ?? { registryId: id, handle, requiresReview: true, proposal: null });
  }
  return proposals;
}

async function run(args) {
  const today = tashkentDate(Date.now());
  if (!args.length) {
    console.log(JSON.stringify(queueWithEvidence(reviewQueue(today), readEvidence()), null, 2));
    return;
  }
  if (args[0] === "--gather") {
    const options = parseGather(args);
    if (!options) throw new EvidenceError("Expected --gather ID [--page URL] [--save].");
    const record = await gatherEvidence(options.id, { today, pages: options.pages });
    console.log(JSON.stringify(record, null, 2));
    if (options.save) {
      // A partial reading must not replace an earlier complete one.
      if (record.failedPages.length) throw new EvidenceError("Not saved: some pages could not be read.");
      mkdirSync(EVIDENCE_DIR, { recursive: true });
      writeFileSync(path.join(EVIDENCE_DIR, `${record.id}.json`), `${JSON.stringify(checkEvidence(record), null, 2)}\n`);
    }
    return;
  }
  if (args[0] === "--channel-id") {
    if (args.length !== 2) throw new EvidenceError("Expected --channel-id ID.");
    console.log(JSON.stringify(await lookUpChannels(args[1], { token: process.env.TELEGRAM_BOT_TOKEN?.trim(), today }), null, 2));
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
  run(process.argv.slice(2)).catch((error) => {
    process.exitCode = 1;
    if (error instanceof EvidenceError) {
      console.error(error.message);
      return;
    }
    // JSON.parse errors may embed user input. Do not print exception details.
    console.error("Unable to propose a pin. Check --candidate ID and the authenticated channel metadata on stdin.");
  });
}
