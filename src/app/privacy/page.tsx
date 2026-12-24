import type { Metadata } from "next";
import { privacyTexts } from "#src/modules/privacy/copy/privacy-texts.ts";
import { countryNames, privacyOperator } from "#src/modules/privacy/server/operator.ts";
import { PrivacyContent } from "#src/modules/privacy/ui/PrivacyContent.tsx";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { mlServiceUrl } from "#src/modules/verification/domain/ml-service-url.ts";
import "./privacy.css";

export const metadata: Metadata = {
  title: "RuFact · Maxfiylik siyosati",
  description: "RuFact nimani saqlaydi, uni kim ko‘radi, kimga yuboradi, qancha vaqt turadi va qanday o‘chirish mumkin.",
};
export const dynamic = "force-dynamic";

export default function PrivacyPage() {
  const operator = privacyOperator();
  const texts = privacyTexts({
    operator: operator && { name: operator.name, contact: operator.contact, country: countryNames(operator.databaseCountry) },
    ownModel: mlServiceUrl(process.env) !== null,
  });
  return (
    <div className="paper-shell">
      <Header />
      <main><PrivacyContent texts={texts} /></main>
      <Footer />
    </div>
  );
}
