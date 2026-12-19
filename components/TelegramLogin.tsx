"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "./LanguageProvider";

const FIELDS = ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"];
const confirmText = {
  uz: (name: string) => `${name} sifatida kirish`,
  ru: (name: string) => `Войти как ${name}`,
  en: (name: string) => `Sign in as ${name}`,
};

/**
 * Telegram Login Widget without its `data-onauth` mode, which needs eval and is blocked by our policy.
 * The widget puts the signed data after "#" (never sent to a server or its logs). The person confirms the
 * account before it is used, so a crafted link cannot silently sign a visitor into someone else's.
 */
export function TelegramLogin({ botUsername, onSignedIn, onError }: { botUsername: string; onSignedIn: () => void; onError: () => void }) {
  const { locale } = useLanguage();
  const host = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    const read = () => {
      const match = /^#tg\?(.+)$/u.exec(window.location.hash);
      if (!match) return;
      const params = new URLSearchParams(match[1]);
      const data = Object.fromEntries(FIELDS.flatMap(field => params.has(field) ? [[field, params.get(field)!]] : []));
      window.history.replaceState(null, "", window.location.pathname);
      if (data.id && data.hash) setPending(data);
    };
    const frame = requestAnimationFrame(read);
    window.addEventListener("hashchange", read);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("hashchange", read); };
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-userpic", "false");
    script.setAttribute("data-auth-url", `${window.location.pathname}#tg`);
    element.replaceChildren(script);
    return () => { element.replaceChildren(); };
  }, [botUsername]);

  async function signIn() {
    try {
      const response = await fetch("/api/auth/telegram", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(pending),
      });
      setPending(null);
      if (response.ok) onSignedIn(); else onError();
    } catch { onError(); }
  }

  return (
    <>
      <div ref={host} />
      {pending ? (
        <button type="button" className="account-primary focus-ring" onClick={() => void signIn()}>
          {confirmText[locale](pending.username ? `@${pending.username}` : pending.first_name || pending.id)}
        </button>
      ) : null}
    </>
  );
}
