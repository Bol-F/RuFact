"use client";

import { Send } from "lucide-react";
import { useEffect, useState } from "react";
import { useLanguage } from "./LanguageProvider";

const FIELDS = ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"];
const copy = {
  uz: { last: "Oxirgi qadam: kirishni tugatish uchun tugmani bosing.", open: "Telegram ilovasida kirish", steps: "Botda Start tugmasini, keyin “RuFact saytiga kirish” tugmasini bosing. Telefon raqami va kod kerak emas.", confirm: (name: string) => `${name} sifatida kirish` },
  ru: { last: "Последний шаг: нажмите кнопку, чтобы завершить вход.", open: "Войти через приложение Telegram", steps: "В боте нажмите Start, затем кнопку «Войти на сайт RuFact». Номер телефона и код не нужны.", confirm: (name: string) => `Войти как ${name}` },
  en: { last: "One last step: press the button to finish signing in.", open: "Sign in with the Telegram app", steps: "In the bot, press Start, then “Sign in to RuFact”. No phone number or code is needed.", confirm: (name: string) => `Sign in as ${name}` },
};

export type TelegramReturn = Record<string, string> | null;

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
      if (data.id) setReturned(data);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return [returned, () => setReturned(null)] as const;
}

/**
 * Sign-in through the bot: its `login_url` button brings the person back with data signed by Telegram. The account
 * is shown for confirmation before it is used, so a crafted link cannot silently sign a visitor into someone else's.
 */
export function TelegramLogin({ botUsername, returned = null, onUsed, onSignedIn, onError }: {
  botUsername: string;
  returned?: TelegramReturn;
  onUsed?: () => void;
  onSignedIn: () => void;
  onError: () => void;
}) {
  const { locale } = useLanguage();

  async function signIn() {
    try {
      const response = await fetch("/api/auth/telegram", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(returned),
      });
      onUsed?.();
      if (response.ok) onSignedIn(); else onError();
    } catch { onError(); }
  }

  if (returned) {
    return (
      <>
        <p role="status"><strong>{copy[locale].last}</strong></p>
        <button type="button" className="account-primary focus-ring" onClick={() => void signIn()}>
          {copy[locale].confirm(returned.username ? `@${returned.username}` : returned.first_name || returned.id)}
        </button>
      </>
    );
  }
  return (
    <>
      <a className="header-signin focus-ring" href={`https://t.me/${botUsername}?start=login`} target="_blank" rel="noopener noreferrer">
        <Send size={17} aria-hidden="true" />{copy[locale].open}
      </a>
      <p>{copy[locale].steps}</p>
    </>
  );
}
