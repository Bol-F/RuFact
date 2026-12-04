import type { Metadata, Viewport } from "next";
import { Literata, Onest } from "next/font/google";
import { FeedbackProvider } from "@/components/FeedbackProvider";
import { LanguageProvider } from "@/components/LanguageProvider";
import { PreferencesProvider } from "@/components/PreferencesProvider";
import { PREFERENCES_BOOT_SCRIPT } from "@/lib/preferences";
import "./globals.css";
import "./shared-ui.css";

// Onest is the interface face. Every subset stays available through
// unicode-range (Uzbek Cyrillic letters such as ў, қ, ғ, ҳ live in
// cyrillic-ext); only the common Latin and Cyrillic files are preloaded.
const onest = Onest({
  variable: "--font-onest",
  subsets: ["latin", "cyrillic", "latin-ext", "cyrillic-ext"],
  display: "swap",
});

// Literata sets headings and quoted text. It is not preloaded, so it never
// competes with the interface font for the first paint.
const literata = Literata({
  variable: "--font-literata",
  subsets: ["latin", "cyrillic", "latin-ext", "cyrillic-ext"],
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
    { media: "(prefers-color-scheme: light)", color: "#f3f4f6" },
    { media: "(prefers-color-scheme: dark)", color: "#121418" },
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
      data-scroll-behavior="smooth"
      className={`${onest.variable} ${literata.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFERENCES_BOOT_SCRIPT }} />
      </head>
      <body>
        <LanguageProvider>
          <PreferencesProvider><FeedbackProvider>{children}</FeedbackProvider></PreferencesProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
