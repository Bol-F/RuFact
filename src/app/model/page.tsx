import type { Metadata } from "next";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { ModelPageContent } from "#src/modules/model-info/ui/ModelPageContent.tsx";

export const metadata: Metadata = {
  title: "RuFact tekshiruv tizimi haqida",
  description: "RuFact matnni qanday tekshiradi: Tavily manbalarni topadi, Gemini da’volarni ular bilan solishtiradi, dastur iqtiboslarni tekshiradi. O‘lchangan sifat va cheklovlar.",
};

export default function ModelPage() {
  return (
    <div className="paper-shell">
      <Header />
      <main>
        <ModelPageContent />
      </main>
      <Footer />
    </div>
  );
}
