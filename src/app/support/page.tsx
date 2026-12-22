import type { Metadata } from "next";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { SupportPageContent } from "#src/modules/billing/ui/SupportPageContent.tsx";
import { getSupportAvailability } from "#src/modules/billing/server/support.ts";
import "./support.css";

export const metadata: Metadata = {
  title: "RuFact’ni qo‘llab-quvvatlash — Support RuFact",
  description: "RuFact loyihasini ixtiyoriy qo‘llab-quvvatlash va yordam berish yo‘llari.",
};

export const dynamic = "force-dynamic";

export default function SupportPage() {
  return (
    <div className="paper-shell">
      <Header />
      <main>
        <SupportPageContent availability={getSupportAvailability()} />
      </main>
      <Footer />
    </div>
  );
}
