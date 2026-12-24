"use client";

import { GirihStar } from "#src/shared/ui/GirihStar.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { errorCopy } from "../copy/error-copy.ts";
import { Footer } from "./Footer.tsx";
import { Header } from "./Header.tsx";

/** Stands in for a page that does not exist or, with `onRetry`, for one that broke. */
export function ErrorScreen({ onRetry }: { onRetry?: () => void }) {
  const copy = errorCopy[useLanguage().locale];
  const { title, text } = onRetry ? copy.failed : copy.missing;
  return (
    <div className="paper-shell">
      <Header />
      <main>
        <div className="content-gutter">
          <div className="page-band error-band">
            <div role={onRetry ? "alert" : undefined}>
              <h1>{title}</h1>
              <p>{text}</p>
              <div className="error-actions">
                {onRetry ? <button type="button" className="focus-ring" onClick={onRetry}>{copy.again}</button> : null}
                {/* A full page load: a link inside the site would not clear an error of the main page itself. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a className="focus-ring" href="/">{copy.check}</a>
              </div>
            </div>
            <GirihStar className="hero-emblem girih-outline" ring />
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
