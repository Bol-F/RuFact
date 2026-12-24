import type { EndedSessions } from "#src/modules/account/application/ended-sessions.ts";
import type { ActivityService } from "#src/modules/activity/application/activity-service.ts";
import type { Entitlement } from "#src/modules/billing/domain/plans.ts";
import { tashkentDay } from "#src/modules/holidays/domain/holiday.ts";
import type { AccountOpening, ListedAccount, OpenedAccount } from "../domain/accounts.ts";

export interface AccountPanelDependencies {
  records: Pick<ActivityService, "accounts" | "recordsByKey">;
  sessions: Pick<EndedSessions, "stillOpen">;
  openings: { writeOpening(opening: AccountOpening, now: number): Promise<void>; latestOpenings(count: number, now: number): Promise<AccountOpening[]> };
  /** The plans of these people, in their order. */
  plans: (ids: number[]) => Promise<(Entitlement | null)[]>;
  /** Null when the site keeps no history. */
  historyOn: (id: number) => Promise<boolean> | null;
  now: () => number;
}

const OPENINGS_SHOWN = 20;

/** What the panel reads about people. Everything throws when the database is silent: half an answer would look like a whole one. */
export function createAccountPanel({ records, sessions, openings, plans, historyOn, now }: AccountPanelDependencies) {
  return {
    async list(): Promise<{ accounts: ListedAccount[]; openings: AccountOpening[] }> {
      const [accounts, latest] = await Promise.all([records.accounts(), openings.latestOpenings(OPENINGS_SHOWN, now())]);
      const bought = await plans(accounts.map(({ person }) => person.id));
      return { accounts: accounts.map((account, index) => ({ ...account, plan: bought[index] })), openings: latest };
    },
    /**
     * One account with its records, or null when it is gone. The privacy page promises that this is written down, so it is
     * written down first: when that fails, nothing is shown.
     */
    async open(admin: number, key: string): Promise<OpenedAccount | null> {
      const { account, visits, actions, signIns } = await records.recordsByKey(key);
      if (!account) return null;
      const { id } = account.person, own = id === admin, time = now();
      if (!own) await openings.writeOpening({ day: tashkentDay(time), admin, account: key }, time);
      const [open, [plan], history] = await Promise.all([sessions.stillOpen(id, signIns), plans([id]), historyOn(id)]);
      return { key, ...account, plan, visits, actions, signIns: open, historyOn: history, own };
    },
  };
}
