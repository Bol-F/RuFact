import { AnalyzerWorkspace } from "@/components/AnalyzerWorkspace";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import "./home.css";
import { Hero } from "@/components/Hero";
import { isGeminiReviewConfigured } from "@/lib/server/gemini-review";

export default function Home() {
  return (
    <div className="paper-shell">
      <Header />
      <main className="home">
        <Hero />
        <AnalyzerWorkspace
          geminiConfigured={isGeminiReviewConfigured()}
        />
      </main>
      <Footer />
    </div>
  );
}
