import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { loginBotUsername } from "#src/modules/account/server/history.ts";
import { accountPanel } from "#src/modules/admin/server/accounts.ts";
import { adminAccessFor } from "#src/modules/admin/server/admin.ts";
import { AccountList } from "#src/modules/admin/ui/AccountList.tsx";
import { AdminGate } from "#src/modules/admin/ui/AdminGate.tsx";
import { recordsOffered } from "#src/modules/activity/server/activity.ts";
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

export default async function AccountsPage() {
  const access = await requireAdmin();
  const data = access.state === "open" ? await accountPanel()?.list().catch(() => null) : null;
  return (
    <div className="paper-shell">
      <Header />
      <main>
        {data ? <AccountList {...data} offered={recordsOffered()} /> : <AdminGate botUsername={loginBotUsername()} unavailable={access.state !== "confirm"} />}
      </main>
      <Footer />
    </div>
  );
}
