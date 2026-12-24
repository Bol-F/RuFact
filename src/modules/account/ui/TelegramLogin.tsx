"use client";

import { Send } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { forgetTabChat } from "../client/history-cloud.ts";
import { unlessSignedOut } from "../client/sign-out.ts";
import { markSignInStarted, signInPurpose, takeSignInStarted, type SignInPurpose } from "../client/sign-in-start.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const FIELDS = ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"];
const copy = {
  uz: { last: "Oxirgi qadam: kirishni tugatish uchun tugmani bosing.", open: "Telegram ilovasida kirish", steps: "Botda Start tugmasini, keyin “RuFact saytiga kirish” tugmasini bosing. Telefon raqami va kod kerak emas.", confirm: (name: string) => `${name} sifatida kirish` },
  ru: { last: "Последний шаг: нажмите кнопку, чтобы завершить вход.", open: "Войти через приложение Telegram", steps: "В боте нажмите Start, затем кнопку «Войти на сайт RuFact». Номер телефона и код не нужны.", confirm: (name: string) => `Войти как ${name}` },
  en: { last: "One last step: press the button to finish signing in.", open: "Sign in with the Telegram app", steps: "In the bot, press Start, then “Sign in to RuFact”. No phone number or code is needed.", confirm: (name: string) => `Sign in as ${name}` },
};

/** `own`: this very browser started it. `purpose` is known only then. */
export type TelegramReturn = { data: Record<string, string>; own: boolean; purpose: SignInPurpose } | null;

/**
 * Reads the data the bot's button brought back and removes it from the address bar at once. Call it from a
 * component that is always mounted on the page, so the data never stays there, even for someone already signed in.
 */
export function useTelegramReturn() {
  const [returned, setReturned] = useState<TelegramReturn>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      if (!params.has("hash")) return;
      const data = Object.fromEntries(FIELDS.flatMap(field => params.has(field) ? [[field, params.get(field)!]] : []));
      window.history.replaceState(null, "", window.location.pathname);
      // "n" is this browser's one-time code; it is not part of what Telegram signed.
      if (!data.id) return;
      const purpose = signInPurpose(window.localStorage);
      const own = takeSignInStarted(window.localStorage, params.get("n"), Date.now());
      setReturned({ data, own, purpose: own ? purpose : "" });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return [returned, () => setReturned(null)] as const;
}

/**
 * Sign-in through the bot: its `login_url` button brings the person back with data signed by Telegram. It is used at
 * once when this browser started the sign-in; otherwise the account is shown for confirmation first.
 */
export function TelegramLogin({ botUsername, purpose, returned = null, onUsed, onSignedIn, onError }: {
  botUsername: string;
  purpose?: SignInPurpose;
  returned?: TelegramReturn;
  onUsed?: () => void;
  onSignedIn: () => void;
  onError: () => void;
}) {
  const { locale } = useLanguage();

  async function signIn() {
    try {
      const response = await unlessSignedOut(fetch("/api/auth/telegram", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(returned?.data),
      }));
      if (!response) return;
      onUsed?.();
      // Turns of a tab chat written before signing in are not this account's to keep.
      if (response.ok) { forgetTabChat(); onSignedIn(); } else onError();
    } catch { onError(); }
  }

  const finishOwnSignIn = useEffectEvent(() => void signIn());
  const own = returned?.own === true;
  useEffect(() => {
    if (own) finishOwnSignIn();
  }, [own]);

  if (returned) {
    return (
      <>
        <p role="status"><strong>{copy[locale].last}</strong></p>
        <button type="button" className="account-primary focus-ring" onClick={() => void signIn()}>
          {copy[locale].confirm(returned.data.username ? `@${returned.data.username}` : returned.data.first_name || returned.data.id)}
        </button>
      </>
    );
  }
  return (
    <>
      <a className="header-signin focus-ring" href={`https://t.me/${botUsername}?start=login`} target="_blank" rel="noopener noreferrer"
        onClick={event => {
          const code = crypto.randomUUID();
          markSignInStarted(window.localStorage, code, Date.now(), purpose);
          event.currentTarget.href = `https://t.me/${botUsername}?start=login_${code}`;
        }}>
        <Send size={17} aria-hidden="true" />{copy[locale].open}
      </a>
      <p>{copy[locale].steps}</p>
    </>
  );
}
