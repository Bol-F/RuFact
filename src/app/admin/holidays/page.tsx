import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { loginBotUsername } from "#src/modules/account/server/history.ts";
import { ADMIN_LOG_SHOWN } from "#src/modules/admin/domain/admin-log.ts";
import { adminAccessFor, adminStore } from "#src/modules/admin/server/admin.ts";
import { AdminGate } from "#src/modules/admin/ui/AdminGate.tsx";
import { HolidayPanel } from "#src/modules/admin/ui/HolidayPanel.tsx";
import { tashkentDay } from "#src/modules/holidays/domain/holiday.ts";
import { holidayService } from "#src/modules/holidays/server/holidays.ts";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";

export const dynamic = "force-dynamic";

/** Whoever is not the admin gets the page of an address that does not exist. Every export below asks this first. */
const requireAdmin = cache(async () => {
  const access = await adminAccessFor((await headers()).get("cookie"));
  if (access.state === "none") notFound();
  return access;
});

async function panelData() {
  try {
    const [holidays, log] = await Promise.all([holidayService()?.list(), adminStore()?.latestLog(ADMIN_LOG_SHOWN, Date.now())]);
    return holidays && log ? { holidays, log, today: tashkentDay(Date.now()) } : null;
  } catch { return null; }
}

export async function generateMetadata(): Promise<Metadata> {
  await requireAdmin();
  return { title: "RuFact · Admin", robots: { index: false } };
}

export default async function HolidaysPage() {
  const access = await requireAdmin();
  const data = access.state === "open" ? await panelData() : null;
  return (
    <div className="paper-shell">
      <Header />
      <main>
        {data ? <HolidayPanel {...data} /> : <AdminGate botUsername={loginBotUsername()} unavailable={access.state !== "confirm"} />}
      </main>
      <Footer />
    </div>
  );
}
