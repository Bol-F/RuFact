import type { Metadata } from "next";
import { ApiDocsContent } from "#src/modules/api-docs/ui/ApiDocsContent.tsx";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";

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
