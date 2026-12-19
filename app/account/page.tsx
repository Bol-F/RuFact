import type { Metadata } from "next";
import { AccountContent } from "@/components/AccountContent";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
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
