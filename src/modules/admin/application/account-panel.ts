import type { EndedSessions } from "#src/modules/account/application/ended-sessions.ts";
import type { ActivityService } from "#src/modules/activity/application/activity-service.ts";
import type { Entitlement } from "#src/modules/billing/domain/plans.ts";
import { tashkentDay } from "#src/modules/holidays/domain/holiday.ts";
import type { AccountOpening, ListedAccount, OpenedAccount, SavedTexts } from "../domain/accounts.ts";

export interface AccountPanelDependencies {
  records: Pick<ActivityService, "accounts" | "recordsByKey">;
  sessions: Pick<EndedSessions, "stillOpen">;
  openings: { writeOpening(opening: AccountOpening, now: number): Promise<void>; latestOpenings(count: number, now: number): Promise<AccountOpening[]> };
  /** The plans of these people, in their order. */
  plans: (ids: number[]) => Promise<(Entitlement | null)[]>;
  /** The saved texts from the time since the person agreed that they may be read. Null when the site saves none. */
  texts: (id: number, agreed: number) => Promise<SavedTexts> | null;
  now: () => number;
}

const OPENINGS_SHOWN = 20;

/** What the panel reads about people. Everything throws when the database is silent: half an answer would look like a whole one. */
export function createAccountPanel({ records, sessions, openings, plans, texts, now }: AccountPanelDependencies) {
  return {
    async list(): Promise<{ accounts: ListedAccount[]; openings: AccountOpening[] }> {
      const [entries, latest] = await Promise.all([records.accounts(), openings.latestOpenings(OPENINGS_SHOWN, now())]);
      const accounts = entries.map(entry => ({ ...entry, person: (entry.account ?? entry.deleted!).person }));
      const bought = await plans(accounts.map(({ person }) => person.id));
      return { accounts: accounts.map((account, index) => ({ ...account, plan: bought[index] })), openings: latest };
    },
    /**
     * One account with its records, or null when it is gone. The privacy page promises that this is written down, so it is
     * written down first: when that fails, nothing is shown.
     */
    async open(admin: number, key: string): Promise<OpenedAccount | null> {
      const { account, deleted, visits, actions, signIns } = await records.recordsByKey(key);
      const person = (account ?? deleted)?.person;
      if (!person) return null;
      const { id } = person, own = id === admin, time = now();
      if (!own) await openings.writeOpening({ day: tashkentDay(time), admin, account: key }, time);
      const [open, [plan], saved] = await Promise.all([
        sessions.stillOpen(id, signIns), plans([id]),
        // Whoever agreed only to an older policy was told that nobody reads the texts.
        account ? texts(id, account.current ? account.agreed : Infinity) : null,
      ]);
      return { key, person, account, deleted, plan, visits, actions, signIns: open, texts: saved, own };
    },
  };
}
