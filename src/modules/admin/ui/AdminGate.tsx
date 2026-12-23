"use client";

import { ArrowLeft } from "lucide-react";
import { TelegramLogin } from "#src/modules/account/ui/TelegramLogin.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { adminCopy } from "../copy/admin-copy.ts";

const noAnswerHere = () => undefined;

/** What the admin sees before the panel opens: the ordinary sign-in is not enough, or the database is silent. */
export function AdminGate({ botUsername, unavailable }: { botUsername: string | null; unavailable: boolean }) {
  const { locale } = useLanguage();
  const copy = adminCopy[locale];
  return (
    <div className="content-gutter account-page">
      <div className="page-band page-band--overlap">
        {/* A full page load, so that the account page is rendered fresh. */}
        <a className="focus-ring" href="/account"><ArrowLeft size={15} aria-hidden="true" />{copy.back}</a>
        <h1>{copy.title}</h1>
      </div>
      {unavailable || !botUsername ? <div className="account-panel"><p role="status">{copy.unavailable}</p></div> : (
        <section className="account-panel" aria-labelledby="admin-confirm">
          <h2 id="admin-confirm">{copy.confirmTitle}</h2>
          <p>{copy.confirmText}</p>
          {/* Telegram brings the admin back to the account page, which finishes the sign-in and opens the panel. */}
          <TelegramLogin botUsername={botUsername} onSignedIn={noAnswerHere} onError={noAnswerHere} />
        </section>
      )}
    </div>
  );
}
