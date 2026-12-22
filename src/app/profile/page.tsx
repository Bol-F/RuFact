import type { Metadata } from "next";
import { Footer } from "#src/modules/site/ui/Footer.tsx";
import { Header } from "#src/modules/site/ui/Header.tsx";
import { ProfileSettings } from "#src/modules/profile/ui/ProfileSettings.tsx";

export const metadata: Metadata = {
  title: "RuFact · Profile and settings",
  description: "Manage your language, reading preferences, design, search topics and local check history.",
};

export default function ProfilePage() {
  return (
    <div className="paper-shell">
      <Header />
      <main><ProfileSettings /></main>
      <Footer />
    </div>
  );
}
