import type { Metadata, Viewport } from "next";
import { Literata, Onest } from "next/font/google";
import { VisitRecorder } from "#src/modules/activity/ui/VisitRecorder.tsx";
import { FeedbackProvider } from "#src/modules/feedback/ui/FeedbackProvider.tsx";
import { HolidayLayer } from "#src/modules/holidays/ui/HolidayLayer.tsx";
import { AGREEMENT_BOOT_SCRIPT } from "#src/modules/privacy/domain/agreement.ts";
import { LanguageProvider } from "#src/shared/ui/LanguageProvider.tsx";
import { Mascot } from "#src/modules/mascot/ui/Mascot.tsx";
import { PreferencesProvider } from "#src/shared/ui/PreferencesProvider.tsx";
import { PREFERENCES_BOOT_SCRIPT, THEME_COLORS } from "#src/shared/client/preferences.ts";
import { historyAvailable } from "#src/modules/account/server/history.ts";
import "./globals.css";
import "./shared-ui.css";
import "./girih.css";

// Onest is the interface face. Every Google subset stays available through
// unicode-range; only latin (which has the Uzbek ʻ ʼ ‘) and cyrillic (which
// has ў) are preloaded. Uzbek Cyrillic қ, ғ and ҳ live in cyrillic-ext and
// load on demand.
const onest = Onest({
  variable: "--font-onest",
  subsets: ["latin", "cyrillic"],
  display: "swap",
});

// Literata sets headings and, in the "serif" reading style, body text. It is
// not preloaded, so it never competes with the interface font for the first
// paint. Two static weights instead of the variable font: headings use only
// 600, which keeps a Russian page under 120 KB of fonts on a phone; heavier
// weights map to 600. It has no ҳ/Ҳ; those fall back to the system serif.
const literata = Literata({
  variable: "--font-literata",
  subsets: ["latin", "cyrillic", "latin-ext", "cyrillic-ext"],
  weight: ["400", "600"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  applicationName: "RuFact",
  title: "RuFact — matn va manbalarni tekshirish",
  description:
    "O‘zbek, rus va ingliz tilidagi matnlarni internet manbalari bilan tekshirish uchun ta’limiy xizmat.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "RuFact",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The boot script below may change data-theme, data-font and
    // data-text-size before React hydrates, so the DOM wins on <html>.
    <html
      lang="uz-Latn-UZ"
      data-locale="uz"
      data-theme="system"
      data-font="original"
      data-text-size="normal"
      // Lets settings offer the account link without asking the server on every page.
      data-account={historyAvailable() ? "on" : undefined}
      data-scroll-behavior="smooth"
      className={`${onest.variable} ${literata.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: `${PREFERENCES_BOOT_SCRIPT};${AGREEMENT_BOOT_SCRIPT}` }} />
      </head>
      <body>
        <LanguageProvider>
          <PreferencesProvider><FeedbackProvider>{children}</FeedbackProvider></PreferencesProvider>
          <Mascot />
          <HolidayLayer />
          <VisitRecorder />
        </LanguageProvider>
      </body>
    </html>
  );
}
