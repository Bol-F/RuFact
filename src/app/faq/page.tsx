import type { Metadata } from "next";
import { Faq } from "#src/modules/site/ui/Faq.tsx";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import "../home.css";

export const metadata: Metadata = {
  title: "RuFact: savol va javoblar",
  description: "RuFact qanday tekshirishi, natijalari va matnlaringiz qayerda saqlanishi haqida savol-javoblar.",
};

export default function FaqPage() {
  return (
    <div className="paper-shell">
      <Header />
      <main>
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
