import { createHmac, randomBytes } from "node:crypto";
import { sessionKey } from "#src/modules/account/application/ended-sessions.ts";
import { createSealer } from "#src/modules/account/application/sealing.ts";
import type { SessionTicket } from "#src/modules/account/domain/session-ticket.ts";
import { NOTICE_VERSION, type Account, type Action, type ActionKind, type Person, type Records, type SignIn, type Visit } from "../domain/activity.ts";
import type { Device } from "../domain/device.ts";

/** One stored row of the list of accounts. Only the last part is sealed: the script has to read the others. */
export interface AccountRow {
  version: string;
  agreed: number;
  since: number;
  lastVisit: number;
  person: string;
}

export interface NewEntry {
  account: string;
  version: string;
  now: number;
  /** "v" or "a", the time and something random. The letter decides what the entry counts as. */
  field: string;
  value: string;
  /** The browser of a visit or a sign-in; an action elsewhere leaves it out. */
  signIn?: { field: string; value: string };
  /** Sealed, when the person has just been named by Telegram. */
  person?: string;
}

/** Every value has its own end. A store that cannot give one throws instead of keeping something for good. */
export interface ActivityStore {
  /** False when no more accounts fit. Keeps the first agreement, and a known name when the new one is missing. */
  agree(account: string, row: { version: string; now: number; person: string; named: boolean }): Promise<boolean>;
  /** "recent": the visit still belongs to the one before. "unknown": the person has not agreed to the current notice. */
  record(entry: NewEntry): Promise<"stored" | "recent" | "unknown">;
  read(account: string): Promise<{ row: AccountRow | null; log: Record<string, string> }>;
  all(): Promise<Record<string, AccountRow>>;
  removeSignIns(account: string, sessions: string[]): Promise<void>;
  /** The row first: from then on, nothing that is still on its way can be recorded. */
  forget(account: string): Promise<void>;
}

const TIME_CHARS = 9;
const inTime = (at: number) => at.toString(36).padStart(TIME_CHARS, "0");
const timeOf = (field: string) => Number.parseInt(field.slice(1, 1 + TIME_CHARS), 36);
const version = String(NOTICE_VERSION);

export function createActivityService({ store, secret, now }: { store: ActivityStore; secret: string; now: () => number }) {
  const { seal, open } = createSealer(secret, "rufact-activity-v1");
  const keyOf = (id: number) => createHmac("sha256", secret).update(`activity-account:${id}`, "utf8").digest("base64url");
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

  function record(id: number, letter: "v" | "a", value: unknown, more: { signIn?: { ticket: SessionTicket; device: Device }; person?: Person } = {}) {
    const account = keyOf(id), time = now();
    const field = `${letter}${inTime(time)}${randomBytes(6).toString("base64url")}`;
    return store.record({
      account, version, now: time, field, value: sealed(account, field, value),
      ...(more.signIn && { signIn: signInOf(account, more.signIn.ticket, more.signIn.device) }),
      ...(more.person?.name && { person: sealed(account, "person", more.person) }),
    });
  }

  function accountOf(account: string, row: AccountRow | null): Account | null {
    const person = row && opened<Person>(account, "person", row.person);
    return person && { person, agreed: row.agreed, current: row.version === version, since: row.since, lastVisit: row.lastVisit };
  }

  async function recordsOf(account: string): Promise<Records> {
    const { row, log } = await store.read(account);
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
    return { account: accountOf(account, row), visits: visits.sort(newest), actions: actions.sort(newest), signIns: signIns.sort((a, b) => seen(b) - seen(a)) };
  }

  return {
    /** False when no more accounts fit; nothing is stored then. */
    agree(person: Person) {
      const account = keyOf(person.id);
      return store.agree(account, { version, now: now(), person: sealed(account, "person", person), named: person.name !== undefined });
    },
    visit: (ticket: SessionTicket, visit: Omit<Visit, "at">) => record(ticket.id, "v", visit, { signIn: { ticket, device: visit.device } }),
    signIn: (ticket: SessionTicket, person: Person, device: Device) => record(ticket.id, "a", { kind: "sign-in" }, { signIn: { ticket, device }, person }),
    action: (id: number, kind: ActionKind) => record(id, "a", { kind }),
    records: (id: number) => recordsOf(keyOf(id)),
    recordsByKey: recordsOf,
    keyOf,
    async accounts() {
      return Object.entries(await store.all()).flatMap(([key, row]) => {
        const account = accountOf(key, row);
        return account ? [{ key, ...account }] : [];
      }).sort((a, b) => b.lastVisit - a.lastVisit);
    },
    removeSignIns: (id: number, sessions: string[]) => store.removeSignIns(keyOf(id), sessions),
    forget: (id: number) => store.forget(keyOf(id)),
  };
}

export type ActivityService = ReturnType<typeof createActivityService>;
