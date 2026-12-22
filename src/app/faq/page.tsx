import type { Metadata } from "next";
import { Faq } from "@/components/Faq";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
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
