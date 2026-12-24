import { createHmac, randomInt } from "node:crypto";
import { createSealer } from "./sealing.ts";
import {
  fitChatTurns, HISTORY_MAX, HISTORY_RETENTION_SECONDS, historyPayload, isHistoryId,
  type CloudChat, type CloudCheck, type CloudHistory, type HistoryKind,
} from "../domain/history-payload.ts";
import { avatarCode, randomAvatar } from "../domain/avatar.ts";
import { accountKey } from "./account-row.ts";
import { parseChatSession, serializeChatSession } from "#src/modules/chat/domain/chat-session.ts";

/** The two names of a person in the database: in the history, and in the list of accounts, where the agreement stands. */
export interface HistoryOwner { user: string; account: string }

/** "agree": the account has not agreed to the current policy. "changed": the chat was deleted or continued elsewhere meanwhile. */
export type SaveResult = "saved" | "off" | "agree" | "full" | "changed";

/**
 * One hash per person: "<kind>:<id>" → "<last saved>|<first saved>|<ciphertext>". Items from before the policy that lets the
 * site's owner read them have no second time. The field "on" was the consent then and means nothing any more.
 */
export interface HistoryStore {
  read(owner: HistoryOwner): Promise<{ state: "on" | "off" | "agree"; items: Record<string, string> }>;
  item(owner: HistoryOwner, field: string): Promise<string | null>;
  /** No room for the history of one more person. */
  isFull(owner: HistoryOwner, now: number): Promise<boolean>;
  /** False when the account has not agreed to the current policy. */
  switchOn(owner: HistoryOwner): Promise<boolean>;
  /** Deletes everything too, also for an account that has not agreed. */
  switchOff(owner: HistoryOwner): Promise<void>;
  /** Only while the account agrees and saving is on. `before`: when the stored item was saved last, or "" when there is none. */
  save(owner: HistoryOwner, item: { field: string; value: string; before: string; max: number; now: number }): Promise<SaveResult>;
  remove(owner: HistoryOwner, ...fields: string[]): Promise<void>;
  /** The texts, but not the picture. */
  clear(owner: HistoryOwner): Promise<void>;
  /** Everything of this person, the picture included. */
  forget(owner: HistoryOwner): Promise<void>;
  /** The person's avatar; somebody new gets the first candidate nobody else has, for good. Null when all are taken, or without the account's agreement. */
  avatar(owner: HistoryOwner, candidates: string[]): Promise<string | null>;
}

const ITEM = /^(\d+)\|(?:(\d+)\|)?([^|]+)$/u;

export function createHistoryService({ store, secret, now }: { store: HistoryStore; secret: string; now: () => number }) {
  const { seal, open } = createSealer(secret, "rufact-history-v1");
  const ownerOf = (userId: number): HistoryOwner => ({
    user: createHmac("sha256", secret).update(`history-user:${userId}`).digest("base64url"), account: accountKey(secret, userId),
  });

  function opened({ user }: HistoryOwner, field: string, value: string) {
    const [, at, first, sealed] = ITEM.exec(value) ?? [];
    const plain = sealed ? open(sealed, `${user}:${field}`) : null;
    return plain === null ? null : { at: Number(at), first: Number(first ?? 0), plain };
  }

  async function read(owner: HistoryOwner) {
    const { state, items } = await store.read(owner);
    const checks: (CloudCheck & { first: number })[] = [], chats: (CloudChat & { first: number })[] = [], expired: string[] = [];
    for (const [field, value] of Object.entries(items)) {
      const match = /^(check|chat):([A-Za-z0-9-]{8,64})$/u.exec(field);
      if (!match) continue;
      if (!(Number(value.split("|", 1)[0]) > now() - HISTORY_RETENTION_SECONDS * 1000)) { expired.push(field); continue; }
      const item = opened(owner, field, value);
      if (!item) continue;
      const { at, first, plain } = item;
      if (match[1] === "check") checks.push({ id: match[2], at, first, text: plain });
      else {
        const turns = parseChatSession(plain);
        if (turns.length) chats.push({ id: match[2], at, first, turns });
      }
    }
    // Items end by themselves. Only those saved before each item had its own end can still be here.
    if (expired.length) await store.remove(owner, ...expired);
    const newest = (a: { at: number }, b: { at: number }) => b.at - a.at;
    return { state, checks: checks.sort(newest), chats: chats.sort(newest) };
  }

  return {
    avatar: (userId: number) => store.avatar(ownerOf(userId), Array.from({ length: 20 }, () => avatarCode(randomAvatar(randomInt)))),
    async list(userId: number): Promise<Pick<CloudHistory, "saving" | "checks" | "chats">> {
      const { state, checks, chats } = await read(ownerOf(userId));
      const saving = state === "on" && !checks.length && !chats.length && await store.isFull(ownerOf(userId), now()) ? "full" : state;
      return { saving, checks: checks.map(({ id, at, text }) => ({ id, at, text })), chats: chats.map(({ id, at, turns }) => ({ id, at, turns })) };
    },
    /**
     * What the site's owner may read: only what was first saved after the person agreed to it. Older texts were saved under the
     * promise that nobody else reads them, and a chat that goes on stays as old as its beginning.
     */
    async readable(userId: number, agreed: number) {
      const { checks, chats } = await read(ownerOf(userId));
      const allowed = ({ first }: { first: number }) => first >= agreed;
      const [openChecks, openChats] = [checks.filter(allowed), chats.filter(allowed)];
      return {
        checks: openChecks.map(({ id, at, text }) => ({ id, at, text })), chats: openChats.map(({ id, at, turns }) => ({ id, at, turns })),
        closed: checks.length + chats.length - openChecks.length - openChats.length,
      };
    },
    switchOn: (userId: number) => store.switchOn(ownerOf(userId)),
    switchOff: (userId: number) => store.switchOff(ownerOf(userId)),
    clear: (userId: number) => store.clear(ownerOf(userId)),
    forget: (userId: number) => store.forget(ownerOf(userId)),
    async remove(userId: number, kind: HistoryKind, id: string) {
      if (isHistoryId(id)) await store.remove(ownerOf(userId), `${kind}:${id}`);
    },
    /**
     * A check is saved as it is. Of a chat only the newest question and answer are taken and added to what is stored: what a
     * tab still holds from before the sign-in, from somebody else or from a deleted chat never gets into the account this way.
     */
    async save(userId: number, kind: HistoryKind, id: unknown, data: unknown): Promise<SaveResult | "invalid"> {
      const given = historyPayload(kind, data);
      if (!isHistoryId(id) || given === null) return "invalid";
      const owner = ownerOf(userId), field = `${kind}:${id}`, time = now();
      let plain = given, before = "", first = time;
      if (kind === "chat") {
        const stored = await store.item(owner, field), item = stored ? opened(owner, field, stored) : null;
        if (stored) before = stored.split("|", 1)[0];
        if (item) first = item.first;
        plain = serializeChatSession(fitChatTurns([...item ? parseChatSession(item.plain) : [], parseChatSession(given).at(-1)!]));
      }
      return store.save(owner, { field, value: `${time}|${first}|${seal(plain, `${owner.user}:${field}`)}`, before, max: HISTORY_MAX[kind], now: time });
    },
  };
}
