import type { Metadata } from "next";
import { AccountContent } from "@/components/AccountContent";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { loginBotUsername } from "@/lib/server/history";

export const metadata: Metadata = { title: "RuFact · Hisob va tarix", robots: { index: false } };
export const dynamic = "force-dynamic";

export default function AccountPage() {
  return (
    <div className="paper-shell">
      <Header />
      <main><AccountContent botUsername={loginBotUsername()} /></main>
      <Footer />
    </div>
  );
}
