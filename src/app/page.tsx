import { AnalyzerWorkspace } from "#src/modules/verification/ui/AnalyzerWorkspace.tsx";
import { Faq } from "#src/modules/site/ui/Faq.tsx";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import "./home.css";
import { Hero } from "#src/modules/site/ui/Hero.tsx";
import { isGeminiReviewConfigured } from "#src/modules/verification/server/assessment.ts";

export default function Home() {
  return (
    <div className="paper-shell">
      <Header />
      <main className="home">
        <Hero />
        <AnalyzerWorkspace
          geminiConfigured={isGeminiReviewConfigured()}
        />
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
