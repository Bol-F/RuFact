// Reviewed public appointments only. A name, appointment or pinned account is
// never evidence that a quotation appeared there or that it is accurate.
import { createResolver } from "./registry/resolve.ts";
import { isRegistryDate, isReviewCurrent, isTelegramChannelId, validOn } from "./registry/types.ts";
import type { RegistryEntry, RegistryReview } from "./registry/types.ts";
import { keyedWords, stemCandidates } from "#src/modules/language/domain/uz-script.ts";
import type { KeyedWord } from "#src/modules/language/domain/uz-script.ts";

interface Position {
  readonly body: string;
  readonly role: string;
  readonly from: string;
  /** Last day in office, inclusive. */
  readonly to: string | null;
  /** URL of an appointment or other primary document in review.evidence. */
  readonly act: string;
  readonly spokespersonOf?: string;
}

interface PublicAccount {
  readonly telegramPeerId: number;
  readonly verifiedAt: string;
  readonly from: string;
  readonly to: string | null;
  readonly evidenceUrl: string;
}

export interface PublicOfficial {
  readonly id: string;
  readonly names: Partial<Record<"uz-latn" | "uz-latn-2026" | "uz-cyrl" | "en" | "ru", readonly string[]>>;
  readonly positions: readonly Position[];
  readonly officialAccounts: readonly PublicAccount[];
  readonly review: RegistryReview;
}

/** Intentionally empty until human reviewers supply sourced records. Never populated from user text. */
export const PUBLIC_OFFICIALS: readonly PublicOfficial[] = Object.freeze([]);

export interface ResolvedOfficial {
  readonly personId: string;
  readonly position: Position;
  readonly jurisdiction: string;
  readonly relation: "person" | "spokespersonOf" | "former";
}

export interface OfficialContext {
  readonly people?: readonly PublicOfficial[];
  readonly asOf?: string;
  readonly reviewDate?: string;
}

function periodValid(period: Position | PublicAccount) {
  return isRegistryDate(period.from) &&
    (period.to === null || (isRegistryDate(period.to) && period.to >= period.from));
}

function reviewedRoles(registry: ReadonlyMap<string, RegistryEntry>, context: OfficialContext) {
  const { people = PUBLIC_OFFICIALS, asOf, reviewDate } = context;
  const resolved: { person: PublicOfficial; official: ResolvedOfficial; proof: (url: string) => boolean }[] = [];
  if (!people.length || !isRegistryDate(asOf) || !isRegistryDate(reviewDate) || asOf > reviewDate) return resolved;
  const resolver = createResolver([...registry.values()]);
  for (const person of people) {
    if (!person.id.trim() || !isReviewCurrent(person, reviewDate)) continue;
    const proof = (url: string) => {
      const source = resolver.resolveUrl(url);
      if (source?.verification !== "linked-from-official") return false;
      const publisher = registry.get(source.registryId);
      return !!publisher && isReviewCurrent(publisher, reviewDate) &&
        person.review.evidence.some(e => e.url === url && isRegistryDate(e.retrievedAt) &&
          e.retrievedAt <= person.review.reviewedAt! && e.note.trim() && validOn(publisher, e.retrievedAt));
    };
    const held = person.positions.filter(p => periodValid(p) && p.from <= asOf);
    const active = held.filter(p => !p.to || asOf <= p.to);
    // Two concurrent appointments require a title-specific review. Never guess.
    if (active.length > 1) continue;
    const position = active[0] ?? held.sort((a, b) => b.to!.localeCompare(a.to!))[0];
    if (!position || !position.role.trim() || !proof(position.act)) continue;
    const body = registry.get(position.body);
    if (!body || !isReviewCurrent(body, reviewDate) || !validOn(body, active.length ? asOf : position.to!)) continue;
    if (position.spokespersonOf !== undefined && position.spokespersonOf !== body.id) continue;
    const relation = !active.length ? "former" : position.spokespersonOf ? "spokespersonOf" : "person";
    resolved.push({ person, official: { personId: person.id, position, relation, jurisdiction: body.jurisdiction }, proof });
  }
  return resolved;
}

/** For an authenticated Telegram event only. Channel ownership never identifies an individual author. */
export function resolvePublicAccount(
  peerId: number, registry: ReadonlyMap<string, RegistryEntry>, context: OfficialContext,
): ResolvedOfficial | null {
  if (!isTelegramChannelId(peerId) || !isRegistryDate(context.asOf)) return null;
  const day = context.asOf;
  const owners = reviewedRoles(registry, context).filter(({ person, official, proof }) =>
    official.relation !== "former" && person.officialAccounts.some(account =>
      account.telegramPeerId === peerId && isRegistryDate(account.verifiedAt) &&
      account.verifiedAt <= person.review.reviewedAt! && proof(account.evidenceUrl) &&
      periodValid(account) && account.from <= day && (!account.to || day <= account.to),
    ),
  );
  return owners.length === 1 ? owners[0].official : null;
}

/** Only explicit, multi-token name forms. Single surnames remain discovery hints. */
export function officialMentions(
  text: string, words: readonly KeyedWord[], registry: ReadonlyMap<string, RegistryEntry>, context: OfficialContext,
) {
  const matches: { start: number; end: number; official: ResolvedOfficial }[] = [];
  const index = new Map<string, { keys: string[]; official: ResolvedOfficial }[]>();
  for (const { person, official } of reviewedRoles(registry, context)) {
    for (const name of Object.values(person.names).flat()) {
      const keys = keyedWords(name, "uz").map(word => word.strict);
      if (keys.length < 2 || keys.length > 8) continue;
      const aliases = index.get(keys[0]) ?? [];
      aliases.push({ keys, official });
      index.set(keys[0], aliases);
    }
  }
  if (!index.size) return matches;
  for (let i = 0; i < words.length; i++) {
    const aliases = index.get(words[i].strict);
    if (!aliases) continue;
    const candidates = aliases.filter(({ keys }) => keys.every((key, j) => {
      const word = words[i + j];
      if (!word || (j && !/^[. \t-]{1,4}$/u.test(text.slice(words[i + j - 1].end, word.start)))) return false;
      return word.strict === key || (j === keys.length - 1 && stemCandidates(word.strict).includes(key));
    }));
    if (new Set(candidates.map(c => c.official.personId)).size !== 1) continue;
    const longest = candidates.sort((a, b) => b.keys.length - a.keys.length)[0];
    const last = i + longest.keys.length - 1;
    matches.push({ start: words[i].start, end: words[last].end, official: longest.official });
    i = last;
  }
  return matches;
}
