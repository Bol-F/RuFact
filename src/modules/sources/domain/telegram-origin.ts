// Pure identity checks for forward_origin taken from an authenticated Telegram event. A pasted
// post, a Telegram URL or a user-provided JSON object cannot establish official provenance.
import { assessReviewedChannel, contextOnly, isReviewCurrent, validOn } from "./authority.ts";
import type { AuthorityClaim, SourceAuthority } from "./authority.ts";
import { REGISTRY_ENTRIES } from "./registry/registry.generated.ts";
import { isRegistryDate, isTelegramChannelId } from "./registry/types.ts";
import type { RegistryEntry } from "./registry/types.ts";
import { tashkentDate } from "#src/shared/dates.ts";

export interface TelegramOrigin {
  registryId: string;
  peerId: number;
  messageId: number;
  /** Original post date in Asia/Tashkent. */
  date: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Pure parsing shared by the review CLI and runtime. This does not authenticate a channel. */
export function parseChannelForward(origin: unknown, today: string) {
  if (!isRegistryDate(today) || !isRecord(origin) || origin.type !== "channel") return null;
  const { chat, date, message_id: messageId } = origin;
  if (!isRecord(chat) || chat.type !== "channel" || !isTelegramChannelId(chat.id)) return null;
  if (typeof messageId !== "number" || !Number.isSafeInteger(messageId) || messageId < 1) return null;
  if (typeof date !== "number" || !Number.isSafeInteger(date) || date < 1 || date > 253402282799) return null;
  const posted = tashkentDate(date * 1000);
  if (posted > today) return null;
  if (chat.username !== undefined &&
      (typeof chat.username !== "string" || !/^[A-Za-z0-9_]{4,32}$/u.test(chat.username))) return null;
  const handle = typeof chat.username === "string" ? `@${chat.username.toLowerCase()}` : null;
  return { peerId: chat.id, messageId, date: posted, handle };
}

function verifiedChannel(origin: unknown, referenceDate: string, entries: readonly RegistryEntry[]) {
  const post = parseChannelForward(origin, referenceDate);
  if (!post) return null;
  const matches = entries.flatMap((entry) => entry.channels
    .filter((channel) => channel.type === "telegram" && channel.telegramPeerId === post.peerId)
    .map((channel) => ({ entry, channel })));
  if (matches.length !== 1) return null;
  const { entry, channel } = matches[0];
  if (!isReviewCurrent(entry, referenceDate) || !validOn(entry, post.date) ||
      channel.verification !== "linked-from-official" || !channel.value.startsWith("@") ||
      !isRegistryDate(channel.peerIdVerifiedAt) || !entry.review.reviewedAt ||
      channel.peerIdVerifiedAt > entry.review.reviewedAt || channel.checkedAt > entry.review.reviewedAt) return null;
  // The numeric id is mandatory. A changed public handle triggers re-review, never a fallback to another id.
  if (post.handle && channel.value.toLowerCase() !== post.handle) return null;
  const { peerId, messageId, date } = post;
  return { entry, channel, identity: { registryId: entry.id, peerId, messageId, date } };
}

export function resolveTelegramOrigin(
  origin: unknown,
  referenceDate: string,
  entries: readonly RegistryEntry[] = REGISTRY_ENTRIES,
): TelegramOrigin | null {
  return verifiedChannel(origin, referenceDate, entries)?.identity ?? null;
}

/** An authentic channel publication can only prove that the matching body made the statement. */
export function assessTelegramSource(
  origin: unknown,
  claim: AuthorityClaim,
  entries: readonly RegistryEntry[] = REGISTRY_ENTRIES,
): SourceAuthority {
  const match = verifiedChannel(origin, claim.referenceDate, entries);
  if (!match) return contextOnly("unknown-channel");
  const { entry, channel, identity } = match;
  if (claim.claimType !== "quote" && claim.claimType !== "official_statement") {
    return contextOnly("statement-only", entry.id);
  }
  if (claim.attributedTo !== entry.id) return contextOnly("different-actor", entry.id);
  if (claim.claimDate && claim.claimDate !== identity.date) return contextOnly("date-mismatch", entry.id);
  const result = assessReviewedChannel(entry, channel, { ...claim, claimDate: identity.date });
  return result.standing === "primary" ? result : contextOnly(result.reason, entry.id);
}
