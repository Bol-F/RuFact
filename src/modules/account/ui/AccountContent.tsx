"use client";

import { ArrowLeft, Check, Copy, LogOut, MessagesSquare, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { accountCopy } from "../copy/account-copy.ts";
import { CHAT_ID_KEY, CHAT_SESSION_KEY, serializeChatSession } from "#src/modules/chat/domain/chat-session.ts";
import { forgetTabChat, setCloudHistoryFlag, setSignedInHint } from "../client/history-cloud.ts";
import type { CloudHistory, HistoryKind } from "../domain/history-payload.ts";
import { localeTags } from "#src/shared/i18n/i18n.ts";
import { agreedHere } from "#src/modules/privacy/client/agreement.ts";
import { AccountRecords, type Deletion } from "./AccountRecords.tsx";
import { otherAccountNoted, reloadForOtherAccount } from "../client/other-account.ts";
import { signOutHere } from "../client/sign-out.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { TelegramLogin, useTelegramReturn } from "./TelegramLogin.tsx";

/** A full load on purpose: it drops the wider sign-in security policy of this page. */
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
const openPanel = () => window.location.assign("/admin");

function send(path: string, body: unknown) {
  return fetch(path, {
    method: "POST", credentials: "same-origin", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

export function AccountContent({ botUsername }: { botUsername: string | null }) {
  const { locale } = useLanguage();
  const copy = accountCopy[locale];
  const [history, setHistory] = useState<CloudHistory | null>(null);
  const [failed, setFailed] = useState(false);
  /** The day's requests are used up, so there is no list. What works without it stays on the page. */
  const [usedUp, setUsedUp] = useState<{ id?: number; available?: boolean } | null>(null);
  const [historyDeleted, setHistoryDeleted] = useState(false);
  /** Loading again must not hide that a change was refused. */
  const [refused, setRefused] = useState(false);
  const [otherAccount, setOtherAccount] = useState(false);
  const [copied, setCopied] = useState("");
  const [reload, setReload] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const [deleted, setDeleted] = useState<Deletion | null>(null);
  const load = useCallback(() => setReload(value => value + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/history", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async response => {
        setUsedUp(response.status === 429 ? await response.json().catch(() => ({})) as { id?: number; available?: boolean } : null);
        if (!response.ok) throw new Error("unavailable");
        const next = await response.json() as CloudHistory;
        // This browser sends nothing without its own agreement, whatever the account says.
        setCloudHistoryFlag(next.saving === "on" && agreedHere());
        setSignedInHint(next.signedIn, next.avatar);
        setHistory(next); setFailed(false);
        if (otherAccountNoted()) setOtherAccount(true);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [reload]);

  const [returned, forgetReturned] = useTelegramReturn();
  const saved = Boolean(history && (history.checks.length || history.chats.length));

  // Also while the site keeps no history: somebody may want to see and delete what else is stored.
  const needsSignIn = Boolean(history && !history.signedIn && (history.available || botUsername));
  // Whoever only wanted to confirm must not end up signed in to another account without a word: then a button asks first.
  const signInReturn = returned?.purpose === "confirm" && returned.data.id !== String(usedUp?.id) ? { ...returned, own: false } : returned;
  // The panel asks its admin for a fresh sign-in now and then. Only a return for the very same account opens it.
  const panelReturn = history?.admin && returned?.data.id === String(history.id) && returned.purpose !== "confirm" ? returned : null;

  async function change(body: { action: string; kind?: HistoryKind; id?: string }) {
    // Turns written while saving was off, or just deleted, must not be uploaded by the next message.
    setRefused(false);
    let currentChat: string | null = null;
    try { currentChat = sessionStorage.getItem(CHAT_ID_KEY); } catch { /* No tab chat. */ }
    if (body.action !== "remove" || body.id === currentChat) forgetTabChat();
    try {
      const response = await send("/api/history", { ...body, account: history?.id ?? usedUp?.id });
      // Somebody else has signed in since this page was opened.
      if (response.status === 409) { reloadForOtherAccount(); return; }
      if (!response.ok) setRefused(true);
      else if (body.action === "remove") {
        // Loading the whole list again for each deleted item would use up the day's requests.
        const list = body.kind === "chat" ? "chats" : "checks";
        setHistory(now => now && { ...now, [list]: now[list].filter(item => item.id !== body.id) });
        setFailed(false);
        return;
      } else if (body.action === "disable") {
        // The page shows it by itself, also when nothing can be loaded after it.
        setCloudHistoryFlag(false);
        if (history) setHistory(now => now && { ...now, saving: "off", checks: [], chats: [] });
        else setHistoryDeleted(true);
      }
    } catch { setRefused(true); }
    setConfirming(false);
    load();
  }

  /** After signing in or out: nothing of the account before stays on the screen, even when the page cannot load again. */
  function startOver() {
    setRefused(false); setConfirming(false); setHistoryDeleted(false); setOtherAccount(false); setUsedUp(null); setFailed(false);
    setHistory(null);
    load();
  }

  async function logout() {
    // Data that Telegram sent for something else must not sign anybody in after this.
    forgetReturned();
    await signOutHere(load);
    startOver();
  }

  async function copyText(id: string, text: string) {
    try { await navigator.clipboard.writeText(text); setCopied(id); } catch { setCopied(""); }
  }

  // Browsers without Uzbek month names print "M12"; a numeric date is readable everywhere.
  const dates = locale === "uz"
    ? new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short" })
    : new Intl.DateTimeFormat(localeTags[locale], { dateStyle: "medium", timeStyle: "short" });
  const remove = (kind: HistoryKind, id: string) => (
    <button type="button" className="account-action focus-ring" onClick={() => void change({ action: "remove", kind, id })}>
      <Trash2 size={16} aria-hidden="true" />{copy.remove}
    </button>
  );
  const turnOff = confirming ? (
    <div role="alert">
      <p>{copy.confirmOff}</p>
      <button type="button" className="account-action focus-ring" onClick={() => void change({ action: "disable" })}>{copy.confirm}</button>
      <button type="button" className="account-action focus-ring" onClick={() => setConfirming(false)}>{copy.cancel}</button>
    </div>
  ) : <button type="button" className="account-action focus-ring" onClick={() => setConfirming(true)}>{copy.turnOff}</button>;

  return (
    <div className="content-gutter account-page">
      <div className="page-band page-band--overlap">
        {/* A full page load leaves the wider sign-in security policy behind. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="focus-ring" href="/"><ArrowLeft size={15} aria-hidden="true" />{copy.back}</a>
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </div>
      {otherAccount ? <p role="status" className="account-panel">{copy.otherAccount}</p> : null}
      {refused || failed && (history || !usedUp) ? <p role="alert" className="account-error">{copy.error}</p> : null}
      {deleted ? <p role="status" className="account-panel">{copy.deleted[deleted]}</p> : null}
      {!history && !failed ? <p role="status">{copy.loading}</p> : null}
      {history && !history.available ? <p role="status" className="account-note">{copy.unavailable}</p> : null}

      {/* Somebody with a copy of this cookie may have used up the day. Signing out ends the copy, and a new sign-in works at once. */}
      {usedUp && !history ? (
        <section className="account-panel" aria-labelledby="account-used-up">
          <h2 id="account-used-up">{copy.usedUp}</h2>
          <p role="alert">{copy.usedUpText}</p>
          {historyDeleted ? <p role="status">{copy.historyDeleted}</p> : usedUp.available && usedUp.id !== undefined ? turnOff : null}
          <button type="button" className="account-action focus-ring" onClick={() => void logout()}><LogOut size={16} aria-hidden="true" />{copy.logout}</button>
          {botUsername ? <TelegramLogin botUsername={botUsername} returned={signInReturn} onUsed={forgetReturned} onSignedIn={startOver} onError={() => setRefused(true)} /> : null}
        </section>
      ) : null}

      {needsSignIn ? (
        <section className="account-panel" aria-labelledby="account-signin">
          <h2 id="account-signin">{copy.signInTitle}</h2>
          <p>{history?.available ? copy.signInHistory : copy.signInRecords} {copy.signInText}</p>
          <a className="account-action focus-ring" href="/privacy">{copy.privacy}</a>
          {botUsername ? <TelegramLogin botUsername={botUsername} returned={signInReturn} onUsed={forgetReturned} onSignedIn={load} onError={() => setFailed(true)} /> : null}
        </section>
      ) : null}

      {history?.signedIn ? (
        <>
          <section className="account-panel" aria-labelledby="account-settings">
            <h2 id="account-settings">{history.available && history.saving !== "agree" ? copy.settings : copy.myAccount}</h2>
            {/* Whoever has not agreed finds the box below, with the records. Until then nothing new is saved. */}
            {history.available && history.saving !== "agree" ? <p>{copy[`${history.saving}Text`]}</p> : null}
            {!history.available ? null
              : history.saving === "off" ? <button type="button" className="account-primary focus-ring" onClick={() => void change({ action: "enable" })}>{copy.turnOn}</button>
              : history.saving === "on" || saved ? turnOff : null}
            <p>{copy.id} {history.id}</p>
            <button type="button" className="account-action focus-ring" onClick={() => void logout()}><LogOut size={16} aria-hidden="true" />{copy.logout}</button>
          </section>

          {history.admin ? (
            <section className="account-panel" aria-labelledby="account-admin">
              <h2 id="account-admin">{copy.admin}</h2>
              <p>{copy.adminText}</p>
              {panelReturn && botUsername
                ? <TelegramLogin botUsername={botUsername} returned={panelReturn} onUsed={forgetReturned} onSignedIn={openPanel} onError={() => setFailed(true)} />
                : <a className="account-primary focus-ring inline-flex items-center" href="/admin">{copy.adminOpen}</a>}
            </section>
          ) : null}
        </>
      ) : null}

      {/* Also while the site keeps no history: whoever is signed in must be able to see, stop and delete the records. */}
      {history?.signedIn && history.id !== undefined ? (
        <AccountRecords key={history.id} account={history.id} botUsername={botUsername} returned={panelReturn ? null : returned} onReturnUsed={forgetReturned}
          onAgreed={load} onSignedOut={gone => { setDeleted(gone); void logout(); }} />
      ) : null}

      {history?.signedIn && (history.saving === "on" || saved) ? (
        <>
          <section className="account-panel" aria-labelledby="account-checks">
            <h2 id="account-checks">{copy.checks}</h2>
            {history.checks.length ? (
              <ol>{history.checks.map(item => (
                <li key={item.id}>
                  <time dateTime={new Date(item.at).toISOString()}>{dates.format(item.at)}</time>
                  <p className="line-clamp-3">{item.text}</p>
                  <button type="button" className="account-action focus-ring" onClick={() => void copyText(item.id, item.text)}>
                    {copied === item.id ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                    <span aria-live="polite">{copied === item.id ? copy.copied : copy.copy}</span>
                  </button>
                  {remove("check", item.id)}
                </li>
              ))}</ol>
            ) : <p>{copy.empty}</p>}
          </section>
          <section className="account-panel" aria-labelledby="account-chats">
            <h2 id="account-chats">{copy.chats}</h2>
            {history.chats.length ? (
              <ol>{history.chats.map(item => (
                <li key={item.id}>
                  <time dateTime={new Date(item.at).toISOString()}>{dates.format(item.at)}</time>
                  <p className="line-clamp-3">{item.turns[0].question}</p>
                  <button type="button" className="account-action focus-ring" onClick={() => {
                    try {
                      sessionStorage.setItem(CHAT_SESSION_KEY, serializeChatSession(item.turns));
                      sessionStorage.setItem(CHAT_ID_KEY, item.id);
                    } catch { setFailed(true); return; }
                    // A full load on purpose: it drops the wider sign-in security policy.
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                    window.location.assign("/chat");
                  }}>
                    <MessagesSquare size={16} aria-hidden="true" />{copy.open}
                  </button>
                  {remove("chat", item.id)}
                </li>
              ))}</ol>
            ) : <p>{copy.empty}</p>}
          </section>
        </>
      ) : null}
    </div>
  );
}
