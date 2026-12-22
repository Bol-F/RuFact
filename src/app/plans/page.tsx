import type { Metadata } from "next";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { PlansPageContent } from "#src/modules/billing/ui/PlansPageContent.tsx";
import "./plans.css";

export const metadata: Metadata = {
  title: "RuFact tariflari — Тарифы RuFact — RuFact plans",
  description: "30 kunlik tariflar: Telegram Stars bilan. 30-дневные тарифы за Telegram Stars. 30-day plans paid with Telegram Stars.",
};

export const dynamic = "force-dynamic";

/** Public, non-secret bot username for the Telegram Login Widget. Invalid values disable the widget. */
function botUsername() {
  const value = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/u, "");
  return value && /^[A-Za-z][A-Za-z0-9_]{4,31}$/u.test(value) ? value : null;
}

export default function PlansPage() {
  return (
    <div className="paper-shell">
      <Header />
      <main>
        <PlansPageContent botUsername={botUsername()} />
      </main>
      <Footer />
    </div>
  );
}
