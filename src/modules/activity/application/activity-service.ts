import { randomBytes } from "node:crypto";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { createSealer } from "#src/modules/account/application/sealing.ts";
import type { SessionTicket } from "#src/modules/account/domain/session-ticket.ts";
import type { Account, Action, ActionKind, DeletedAccount, Origin, Person, Records, SignIn, Visit } from "../domain/activity.ts";
import type { Device } from "../domain/device.ts";
import { AGREED, AGREED_WITHOUT_HISTORY, accountKey } from "#src/modules/account/application/account-row.ts";

/** One stored row of the list of accounts. Only the last part is sealed: the script has to read the others. */
export interface AccountRow {
  version: string;
  agreed: number;
  since: number;
  lastSeen: number;
  person: string;
}

/** The row of an account that its owner deleted, and when that was. */
export interface DeletedRow extends AccountRow { at: number }

export interface NewEntry {
  account: string;
  now: number;
  /** "v" or "a", the time and something random. The letter decides what the entry counts as. */
  field: string;
  value: string;
  /** The browser of a visit or a sign-in; an action elsewhere leaves it out. */
  signIn?: { field: string; value: string };
  /** Sealed, when the person has just been named by Telegram. */
  person?: string;
  /** Sealed: where the person is now, for the list of accounts. Ends after 30 days like a visit. */
  from?: string;
  /** The person was here or in the bot, so the account's year starts again. */
  seen?: boolean;
}

/** Whether checks and chats are saved for somebody who agreed. "full": there is no room for another account. "none": see `renew`. */
export type Agreed = "saving" | "not-saving" | "full" | "none";

/** Every value has its own end. A store that cannot give one throws instead of keeping something for good. */
export interface ActivityStore {
  /**
   * Keeps the first agreement, a history that was switched off, and a known name when the new one is missing. `renew` leaves an
   * account alone that has not agreed to the current policy.
   */
  agree(account: string, row: { now: number; person: string; named: boolean; renew: boolean }): Promise<Agreed>;
  /** "recent": the visit still belongs to the one before. "unknown": the person has not agreed to the current policy. */
  record(entry: NewEntry): Promise<"stored" | "recent" | "unknown">;
  rows(account: string): Promise<{ row: AccountRow | null; deleted: DeletedRow | null }>;
  /** The rows together with everything that was recorded. */
  read(account: string): Promise<{ row: AccountRow | null; deleted: DeletedRow | null; log: Record<string, string> }>;
  all(): Promise<{ rows: Record<string, AccountRow>; deleted: Record<string, DeletedRow>; last: Record<string, string> }>;
  isFull(): Promise<boolean>;
  removeSignIns(account: string, sessions: string[]): Promise<void>;
  /** From then on nothing can be recorded. The row and the entries stay for 30 days, unless the agreement was an older one. */
  end(account: string, now: number): Promise<void>;
  /** The rest of a deleted account at once: all of it, or only these entries when there is a new account by now. */
  erase(account: string, entries: string[] | null): Promise<void>;
}

const TIME_CHARS = 9;
const inTime = (at: number) => at.toString(36).padStart(TIME_CHARS, "0");
const timeOf = (field: string) => Number.parseInt(field.slice(1, 1 + TIME_CHARS), 36);
const BOT_KINDS: readonly ActionKind[] = ["bot-check", "bot-chat"];

export function createActivityService({ store, secret, now }: { store: ActivityStore; secret: string; now: () => number }) {
  const { seal, open } = createSealer(secret, "rufact-activity-v1");
  const keyOf = (id: number) => accountKey(secret, id);
  /** Bound to its account and field, so that a value moved elsewhere in the database does not open. */
  const sealed = (account: string, field: string, value: unknown) => seal(JSON.stringify(value), `${account}:${field}`);
  function opened<T>(account: string, field: string, value: string): T | null {
    const text = open(value, `${account}:${field}`);
    try { return text === null ? null : JSON.parse(text) as T; } catch { return null; }
  }

  const signInOf = (account: string, { number, started }: SessionTicket, device: Device) => {
    const field = `s${sessionKey(number)}`;
    return { field, value: sealed(account, field, { started, device }) };
  };

  function record(id: number, letter: "v" | "a", value: unknown, more: { ticket?: SessionTicket; from?: Origin; person?: Person; seen?: boolean } = {}) {
    const account = keyOf(id), time = now();
    const field = `${letter}${inTime(time)}${randomBytes(6).toString("base64url")}`;
    return store.record({
      account, now: time, field, value: sealed(account, field, value), seen: more.seen,
      ...(more.ticket && more.from?.device && { signIn: signInOf(account, more.ticket, more.from.device) }),
      ...(more.from && { from: sealed(account, "last", more.from) }),
      ...(more.person?.name && { person: sealed(account, "person", more.person) }),
    });
  }

  function accountOf(account: string, row: AccountRow | null): Account | null {
    const person = row && opened<Person>(account, "person", row.person);
    return person && {
      person, agreed: row.agreed, current: row.version === AGREED || row.version === AGREED_WITHOUT_HISTORY, saving: row.version === AGREED,
      since: row.since, lastSeen: row.lastSeen,
    };
  }

  function deletedOf(account: string, row: DeletedRow | null): DeletedAccount | null {
    const person = row && opened<Person>(account, "person", row.person);
    return person && { person, at: row.at, since: row.since, lastSeen: row.lastSeen };
  }

  async function recordsOf(account: string): Promise<Records> {
    const { row, deleted, log } = await store.read(account);
    const visits: Visit[] = [], actions: Action[] = [], signIns: SignIn[] = [];
    for (const [field, value] of Object.entries(log)) {
      if (field.startsWith("s")) {
        const cut = value.indexOf("|");
        const found = opened<{ started: number; device: Device }>(account, field, value.slice(cut + 1));
        if (found) signIns.push({ session: field.slice(1), lastVisit: Number(value.slice(0, cut)) || null, ...found });
      } else if (field.startsWith("v")) {
        const found = opened<Omit<Visit, "at">>(account, field, value);
        if (found) visits.push({ at: timeOf(field), ...found });
      } else {
        const found = opened<Omit<Action, "at">>(account, field, value);
        if (found) actions.push({ at: timeOf(field), ...found });
      }
    }
    const newest = (a: { at: number }, b: { at: number }) => b.at - a.at;
    const seen = (signIn: SignIn) => signIn.lastVisit ?? signIn.started;
    return { account: accountOf(account, row), deleted: deletedOf(account, deleted), visits: visits.sort(newest), actions: actions.sort(newest), signIns: signIns.sort((a, b) => seen(b) - seen(a)) };
  }

  return {
    /** "full" when no more accounts fit; nothing is stored then. `renew` is for somebody who comes back without a new tick. */
    agree(person: Person, renew = false) {
      const account = keyOf(person.id);
      return store.agree(account, { now: now(), person: sealed(account, "person", person), named: person.name !== undefined, renew });
    },
    visit: (ticket: SessionTicket, visit: Omit<Visit, "at">) => record(ticket.id, "v", visit, { ticket, from: { place: visit.place, device: visit.device }, seen: true }),
    signIn: (ticket: SessionTicket, person: Person, from: Origin) => record(ticket.id, "a", { kind: "sign-in", ...from }, { ticket, from, person, seen: true }),
    /** Using the bot keeps an account alive. On the site the visit has already done that. */
    action: (id: number, kind: ActionKind, from: Origin = {}) => record(id, "a", { kind, ...from }, { seen: BOT_KINDS.includes(kind) }),
    /** Whether the person agreed or deleted an account, without a look at what was recorded. All that their own page needs. */
    async standing(id: number): Promise<Pick<Records, "account" | "deleted">> {
      const key = keyOf(id), { row, deleted } = await store.rows(key);
      return { account: accountOf(key, row), deleted: deletedOf(key, deleted) };
    },
    records: (id: number) => recordsOf(keyOf(id)),
    recordsByKey: recordsOf,
    keyOf,
    /** Everybody who agreed and everybody who deleted an account in the last 30 days, the last one seen first. */
    async accounts(): Promise<AccountEntry[]> {
      const { rows, deleted, last } = await store.all();
      return [...new Set([...Object.keys(rows), ...Object.keys(deleted)])].flatMap(key => {
        const account = accountOf(key, rows[key] ?? null), gone = deletedOf(key, deleted[key] ?? null);
        return account || gone ? [{ key, account, deleted: gone, last: last[key] ? opened<Origin>(key, "last", last[key]) : null }] : [];
      }).sort((a, b) => (b.account ?? b.deleted)!.lastSeen - (a.account ?? a.deleted)!.lastSeen);
    },
    /** There is no room for another account. */
    isFull: () => store.isFull(),
    removeSignIns: (id: number, sessions: string[]) => store.removeSignIns(keyOf(id), sessions),
    /** The person deletes the account or takes the agreement back. */
    end: (id: number) => store.end(keyOf(id), now()),
    /** What is left of a deleted account, at once. The entries of an account opened since then stay. */
    async erase(key: string) {
      const { row, deleted, log } = await store.read(key);
      if (!deleted) return false;
      await store.erase(key, row && Object.keys(log).filter(field => !field.startsWith("s") && timeOf(field) < row.since));
      return true;
    },
  };
}

/** One line of the list of accounts. */
export interface AccountEntry {
  key: string;
  account: Account | null;
  deleted: DeletedAccount | null;
  /** Where the person was seen last, unless that is more than 30 days ago. */
  last: Origin | null;
}

export type ActivityService = ReturnType<typeof createActivityService>;
