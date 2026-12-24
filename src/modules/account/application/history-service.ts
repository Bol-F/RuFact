import { createHmac, randomInt } from "node:crypto";
import { createSealer } from "#src/platform/sealing.ts";
import {
  HISTORY_MAX, HISTORY_RETENTION_SECONDS, historyPayload, isHistoryId,
  type CloudChat, type CloudCheck, type HistoryKind,
} from "../domain/history-payload.ts";
import { avatarCode, randomAvatar } from "../domain/avatar.ts";
import { parseChatSession } from "#src/modules/chat/domain/chat-session.ts";

/** One hash per user: the field "on" is the consent, other fields are "<kind>:<id>" → "<ms>|<ciphertext>". */
export interface HistoryStore {
  read(key: string): Promise<Record<string, string>>;
  /** False when the service already holds history for as many users as it can. */
  enable(key: string, now: number): Promise<boolean>;
  /** Writes only while consent is present, then drops expired and surplus items of that kind. */
  save(key: string, field: string, value: string, max: number, now: number): Promise<boolean>;
  remove(key: string, ...fields: string[]): Promise<void>;
  disable(key: string): Promise<void>;
  isOn(key: string): Promise<boolean>;
  /** Everything of this user, the avatar included. */
  forget(key: string): Promise<void>;
  /** The user's avatar; a new user gets the first candidate nobody else has, for good. Null when all are taken. */
  avatar(key: string, candidates: string[]): Promise<string | null>;
  /** Counts a request and reports whether the user is still under the per-minute limit. */
  allow(key: string): Promise<boolean>;
}

export function createHistoryService({ store, secret, now }: { store: HistoryStore; secret: string; now: () => number }) {
  const { seal, open } = createSealer(secret, "rufact-history-v1");
  const userKey = (userId: number) => createHmac("sha256", secret).update(`history-user:${userId}`).digest("base64url");

  return {
    allow: (userId: number) => store.allow(userKey(userId)),
    avatar: (userId: number) => store.avatar(userKey(userId), Array.from({ length: 20 }, () => avatarCode(randomAvatar(randomInt)))),
    async list(userId: number) {
      const key = userKey(userId);
      const fields = await store.read(key);
      const checks: CloudCheck[] = [];
      const chats: CloudChat[] = [];
      const enabled = fields.on !== undefined;
      const expired: string[] = [];
      if (enabled) for (const [field, value] of Object.entries(fields)) {
        const match = /^(check|chat):([A-Za-z0-9-]{8,64})$/u.exec(field);
        const separator = value.indexOf("|");
        const at = Number(value.slice(0, separator));
        if (!match || separator < 1) continue;
        if (!(at > now() - HISTORY_RETENTION_SECONDS * 1000)) { expired.push(field); continue; }
        const plain = open(value.slice(separator + 1), `${key}:${field}`);
        if (plain === null) continue;
        if (match[1] === "check") checks.push({ id: match[2], at, text: plain });
        else {
          const turns = parseChatSession(plain);
          if (turns.length) chats.push({ id: match[2], at, turns });
        }
      }
      // Items end by themselves. Only those saved before each item had its own end can still be here.
      if (expired.length) await store.remove(key, ...expired);
      const newest = (a: { at: number }, b: { at: number }) => b.at - a.at;
      return { enabled, checks: checks.sort(newest), chats: chats.sort(newest) };
    },
    enable: (userId: number) => store.enable(userKey(userId), now()),
    async disable(userId: number) { await store.disable(userKey(userId)); },
    /** Whether the history is switched on, without reading any of it. */
    isOn: (userId: number) => store.isOn(userKey(userId)),
    forget: (userId: number) => store.forget(userKey(userId)),
    async remove(userId: number, kind: HistoryKind, id: string) {
      if (isHistoryId(id)) await store.remove(userKey(userId), `${kind}:${id}`);
    },
    async save(userId: number, kind: HistoryKind, id: unknown, data: unknown): Promise<"saved" | "off" | "invalid"> {
      const plain = historyPayload(kind, data);
      if (!isHistoryId(id) || plain === null) return "invalid";
      const key = userKey(userId);
      const field = `${kind}:${id}`;
      const time = now();
      return await store.save(key, field, `${time}|${seal(plain, `${key}:${field}`)}`, HISTORY_MAX[kind], time) ? "saved" : "off";
    },
  };
}
