import type { Metadata } from "next";
import { ApiDocsContent } from "@/components/ApiDocsContent";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";

export const metadata: Metadata = {
  title: "RuFact · API",
  description: "RuFact HTTP API: text check, AI chat and file text extraction.",
};

export default function ApiDocsPage() {
  return (
    <div className="paper-shell">
      <Header />
      <main><ApiDocsContent /></main>
      <Footer />
    </div>
  );
}
