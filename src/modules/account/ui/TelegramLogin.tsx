"use client";

import { Send } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { agreementReady } from "#src/modules/privacy/client/agreement.ts";
import { useAgreed } from "#src/modules/privacy/client/useAgreed.ts";
import { AGREEMENT_CHANGED } from "#src/modules/privacy/domain/agreement.ts";
import { AgreementTick } from "#src/modules/privacy/ui/AgreementTick.tsx";
import { forgetTabChat, setCloudHistoryFlag } from "../client/history-cloud.ts";
import { unlessSignedOut } from "../client/sign-out.ts";
import { markSignInStarted, SIGN_IN_WINDOW_MS, takeSignInStarted, type SignInPurpose, type SignInStart } from "../client/sign-in-start.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

const FIELDS = ["id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"];
const copy = {
  uz: { last: "Oxirgi qadam: kirishni tugatish uchun tugmani bosing.", open: "Telegram ilovasida kirish", steps: "Botda Start tugmasini, keyin “RuFact saytiga kirish” tugmasini bosing. Telefon raqami va kod kerak emas.", confirm: (name: string) => `${name} sifatida kirish`, without: "Faqat ma’lumotlarimni ko‘rish yoki o‘chirish", withoutText: "Buning uchun rozilik kerak emas, yangi hech narsa saqlanmaydi.", notStartedHere: (id: string) => `Faqat bu o‘zingizning Telegram hisobingiz bo‘lsa (ID ${id}), davom eting: tekshiruv va suhbatlaringiz shu hisobda saqlanadi.` },
  ru: { last: "Последний шаг: нажмите кнопку, чтобы завершить вход.", open: "Войти через приложение Telegram", steps: "В боте нажмите Start, затем кнопку «Войти на сайт RuFact». Номер телефона и код не нужны.", confirm: (name: string) => `Войти как ${name}`, without: "Только посмотреть или удалить мои данные", withoutText: "Для этого согласие не нужно, ничего нового не сохраняется.", notStartedHere: (id: string) => `Продолжайте, только если это ваш аккаунт Telegram (ID ${id}): ваши проверки и разговоры будут сохраняться в нём.` },
  en: { last: "One last step: press the button to finish signing in.", open: "Sign in with the Telegram app", steps: "In the bot, press Start, then “Sign in to RuFact”. No phone number or code is needed.", confirm: (name: string) => `Sign in as ${name}`, without: "Only see or delete my data", withoutText: "This needs no agreement, and nothing new is stored.", notStartedHere: (id: string) => `Go on only if this is your own Telegram account (ID ${id}). Your checks and chats will be saved in it.` },
};

/** `own`: this very browser started it. The rest is known only then. */
export type TelegramReturn = { data: Record<string, string>; own: boolean } & SignInStart | null;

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
      const start = takeSignInStarted(window.localStorage, params.get("n"), Date.now());
      setReturned({ data, own: start !== null, purpose: start?.purpose ?? "", ticked: start?.ticked ?? false });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return [returned, () => setReturned(null)] as const;
}

/**
 * Sign-in through the bot: its `login_url` button brings the person back with data signed by Telegram. It is used at
 * once when this browser started the sign-in; otherwise the account is shown for confirmation first. Without the tick under
 * the privacy policy somebody can only sign in to see and delete what is stored.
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
  const agreed = useAgreed();
  const primary = useRef<HTMLButtonElement>(null), link = useRef<HTMLAnchorElement>(null);
  // Whoever confirms is signed in already. That is only for ending sign-ins and for deleting.
  const mustAgree = purpose !== "confirm" && !agreed;
  // Only a tick made here and just now speaks for the account. An older one may be somebody else's, also on a page left open.
  const tickedAt = useRef(-Infinity);
  const tickedNow = () => Date.now() - tickedAt.current < SIGN_IN_WINDOW_MS;

  async function signIn() {
    try {
      const response = await unlessSignedOut(fetch("/api/auth/telegram", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...returned?.data, ...((returned?.ticked || tickedNow()) && { ticked: true }) }),
      }));
      if (!response) return;
      onUsed?.();
      // The server clears the older tick of this browser when the account itself has not agreed.
      window.dispatchEvent(new Event(AGREEMENT_CHANGED));
      // Turns of a tab chat written before signing in are not this account's to keep.
      if (response.ok) {
        // Nor is an answer that is still under way. The page switches saving on again when it has read the account.
        if (purpose !== "confirm") setCloudHistoryFlag(false);
        forgetTabChat();
        onSignedIn();
      } else onError();
    } catch { onError(); }
  }

  const finishOwnSignIn = useEffectEvent(() => void signIn());
  const own = returned?.own === true && !mustAgree;
  useEffect(() => {
    if (own) finishOwnSignIn();
  }, [own]);

  if (returned) {
    return (
      <>
        <p role="status"><strong>{copy[locale].last}</strong></p>
        {/* Somebody may have sent this link, to have another person's texts saved in their own account. */}
        {returned.own || purpose === "confirm" ? null : <p>{copy[locale].notStartedHere(returned.data.id)}</p>}
        {mustAgree ? <AgreementTick onTick={() => { tickedAt.current = Date.now(); }} onAgreed={() => primary.current?.focus()} /> : null}
        <button type="button" ref={primary} className="account-primary focus-ring"
          onClick={async () => { if (!mustAgree || await agreementReady()) void signIn(); }}>
          {copy[locale].confirm(returned.data.username ? `@${returned.data.username}` : returned.data.first_name || returned.data.id)}
        </button>
        {mustAgree ? (
          <div>
            <button type="button" className="account-action focus-ring" onClick={() => void signIn()}>{copy[locale].without}</button>
            <p>{copy[locale].withoutText}</p>
          </div>
        ) : null}
      </>
    );
  }
  return (
    <>
      {mustAgree ? <AgreementTick onTick={() => { tickedAt.current = Date.now(); }} onAgreed={() => link.current?.focus()} /> : null}
      <a ref={link} className="header-signin focus-ring" href={`https://t.me/${botUsername}?start=login`} target="_blank" rel="noopener noreferrer"
        onClick={event => {
          const code = crypto.randomUUID();
          markSignInStarted(window.localStorage, code, Date.now(), { purpose: purpose ?? "", ticked: tickedNow() });
          event.currentTarget.href = `https://t.me/${botUsername}?start=login_${code}`;
        }}>
        <Send size={17} aria-hidden="true" />{copy[locale].open}
      </a>
      <p>{copy[locale].steps}</p>
    </>
  );
}
