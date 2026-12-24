import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { loginBotUsername } from "#src/modules/account/server/history.ts";
import { isAccountKey } from "#src/modules/admin/domain/accounts.ts";
import { accountPanel } from "#src/modules/admin/server/accounts.ts";
import { adminAccessFor } from "#src/modules/admin/server/admin.ts";
import { AccountDetails } from "#src/modules/admin/ui/AccountDetails.tsx";
import { AdminGate } from "#src/modules/admin/ui/AdminGate.tsx";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";

export const dynamic = "force-dynamic";

/** Whoever is not the admin gets the page of an address that does not exist. Every export below asks this first. */
const requireAdmin = cache(async () => {
  const access = await adminAccessFor((await headers()).get("cookie"));
  if (access.state === "none") notFound();
  return access;
});

export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: "RuFact · Admin", robots: { index: false } };
}

export default async function AccountPage(props: { params: Promise<{ account: string }> }) {
  const access = await requireAdmin();
  const { account: key } = await props.params;
  // Undefined when the database is silent, null when there is no such account.
  const account = access.state !== "open" ? undefined : isAccountKey(key) ? await accountPanel()?.open(access.id, key).catch(() => undefined) : null;
  return (
    <div className="paper-shell">
      <Header />
      <main>
        {account !== undefined ? <AccountDetails account={account} />
          : <AdminGate botUsername={loginBotUsername()} unavailable={access.state !== "confirm"} />}
      </main>
      <Footer />
    </div>
  );
}
