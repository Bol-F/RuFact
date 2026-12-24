import type { Metadata } from "next";
import { AccountContent } from "#src/modules/account/ui/AccountContent.tsx";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { loginBotUsername } from "#src/modules/account/server/history.ts";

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
