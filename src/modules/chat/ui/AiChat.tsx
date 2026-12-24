"use client";

import {
  ArrowUp, ArrowDown, ArrowLeft, ArrowRight, ArrowUpLeft, Check, Copy, ExternalLink, Globe2,
  LogOut, Maximize2, Minimize2, ShieldCheck, Square, SquarePen,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { endOfLongWait, parseRetryAfter } from "#src/shared/retry-after.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { chatCopy } from "../copy/chat-copy.ts";
import { CHAT_MESSAGE_LIMIT, CHAT_PAGES, recentChatMessages, safeChatPages, safeChatSources, type ChatMessage, type ChatReply } from "../domain/chat.ts";
import { chatPageLabel } from "../copy/chat-pages.ts";
import { saveCheckDraft } from "#src/modules/verification/client/check-draft.ts";
import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import { cloudHistoryState, forgetTabChat, saveToAccount, savingMark, subscribeCloudHistory } from "#src/modules/account/client/history-cloud.ts";
import { fitChatTurns } from "#src/modules/account/domain/history-payload.ts";
import { agreementReady, askForAgreement } from "#src/modules/privacy/client/agreement.ts";
import { NOT_AGREED } from "#src/modules/privacy/domain/agreement.ts";
import { AgreementTick } from "#src/modules/privacy/ui/AgreementTick.tsx";
import { CHAT_ID_KEY, CHAT_SESSION_KEY, VISIBLE_TURN_LIMIT, parseChatSession, serializeChatSession, type ChatTurn } from "../domain/chat-session.ts";

function Answer({ reply }: { reply: Extract<ChatReply, { status: "complete" }> }) {
  // Text nodes only; turn real citation numbers into safe links, never render AI HTML.
  return <p className="whitespace-pre-wrap break-words text-base leading-relaxed">{reply.text.split(/(\[\d+\])/g).map((part, index) => {
    const number = /^\[(\d+)\]$/.exec(part);
    const source = number ? reply.sources[Number(number[1]) - 1] : undefined;
    return source ? <a key={index} href={source.url} target="_blank" rel="noopener noreferrer" aria-label={`${part} ${source.title}`} className="focus-ring rounded text-brand underline decoration-brand/40 underline-offset-4">{part}</a> : part;
  })}</p>;
}

const controls = {
  uz: { focus: "To‘liq ekran", exit: "Oddiy ko‘rinish", last: "Oxirgi xabarga o‘tish", copy: "Nusxalash", copied: "Nusxalandi", failed: "Nusxalab bo‘lmadi" },
  ru: { focus: "На весь экран", exit: "Обычный вид", last: "К последнему сообщению", copy: "Копировать", copied: "Скопировано", failed: "Не удалось скопировать" },
  en: { focus: "Full screen", exit: "Exit full screen", last: "Jump to latest message", copy: "Copy answer", copied: "Copied", failed: "Couldn’t copy answer" },
};

function CopyAnswer({ text }: { text: string }) {
  const { locale } = useLanguage();
  const [status, setStatus] = useState<"copy" | "copied" | "failed">("copy");
  useEffect(() => {
    if (status === "copy") return;
    const timer = window.setTimeout(() => setStatus("copy"), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <button type="button" className="copy-answer focus-ring" onClick={copy}>
      {status === "copied" ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      <span aria-live="polite">{controls[locale][status]}</span>
    </button>
  );
}

function conversationId() {
  const fresh = crypto.randomUUID();
  try {
    const saved = sessionStorage.getItem(CHAT_ID_KEY);
    if (saved) return saved;
    sessionStorage.setItem(CHAT_ID_KEY, fresh);
  } catch { /* Each answer is then saved as its own conversation. */ }
  return fresh;
}

export function AiChat() {
  const { locale } = useLanguage();
  const router = useRouter();
  const copy = chatCopy[locale];
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showLatest, setShowLatest] = useState(false);
  const cloudHistory = useSyncExternalStore(subscribeCloudHistory, cloudHistoryState, () => "off");
  const focusLabel = expanded ? controls[locale].exit : controls[locale].focus;
  useEffect(() => {
    if (!expanded) return;
    const exit = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) setExpanded(false);
    };
    document.addEventListener("keydown", exit);
    return () => document.removeEventListener("keydown", exit);
  }, [expanded]);
  const controller = useRef<AbortController | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  const latestReply = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let saved: ChatTurn[] = [];
    try { saved = parseChatSession(sessionStorage.getItem(CHAT_SESSION_KEY)); } catch { /* Storage may be disabled. In-memory chat still works. */ }
    startTransition(() => { setTurns(saved); setRestored(saved.length > 0); setReady(true); });
    return () => controller.current?.abort();
  }, []);
  useEffect(() => {
    if (!ready) return;
    try {
      if (turns.some(turn => turn.reply)) sessionStorage.setItem(CHAT_SESSION_KEY, serializeChatSession(turns));
      else sessionStorage.removeItem(CHAT_SESSION_KEY);
    } catch { /* Never block chat when private browsing or quota prevents storage. */ }
  }, [turns, ready]);
  useEffect(() => {
    const container = thread.current;
    if (!turns.length || !container) return;
    const reply = latestReply.current;
    const top = turns.at(-1)?.reply && reply
      ? reply.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 12
      : container.scrollHeight;
    container.scrollTo({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [turns, busy]);
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 128)}px`;
  }, [draft]);

  async function ask(question: string, retry = false) {
    if (!ready || controller.current || !question.trim() || question.trim().length > CHAT_MESSAGE_LIMIT) return;
    if (!await agreementReady() || controller.current) return;
    const completed = retry ? turns.slice(0, -1) : turns;
    // Answers from before the chat became a helper have sources; they are not context for it.
    const history: ChatMessage[] = completed.flatMap(turn => turn.reply && !turn.reply.sources.length ? [{ role: "user", content: turn.question }, { role: "assistant", content: turn.reply.text }] : []);
    const messages = recentChatMessages([...history, { role: "user", content: question.trim() }]);
    const abort = new AbortController(), mark = savingMark();
    controller.current = abort;
    setBusy(true); setError(""); setDraft(""); setRestored(false);
    setTurns([...completed.filter(turn => turn.reply), { question: question.trim() }].slice(-VISIBLE_TURN_LIMIT));
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages, locale }), signal: AbortSignal.any([abort.signal, AbortSignal.timeout(35_000)]) });
      const reply = await response.json() as ChatReply;
      if (controller.current !== abort) return;
      if (response.status === NOT_AGREED.status) {
        // The question goes back into its box and can be sent again after the tick.
        setTurns(completed); setDraft(question);
        askForAgreement();
        return;
      }
      if (!response.ok || reply.status !== "complete") {
        const opens = endOfLongWait(parseRetryAfter(response.headers.get("Retry-After")));
        setError(reply.status === "unavailable" && reply.reason === "limited" ? opens ? copy.limitedUntil.replace("{time}", opens) : copy.limited : reply.status === "unavailable" && reply.reason === "not-configured" ? copy.notConfigured : copy.unavailable);
      } else if (typeof reply.text === "string" && Array.isArray(reply.sources)) {
        const pages = safeChatPages(reply.pages);
        const answered: typeof reply = {
          status: "complete", text: reply.text.slice(0, CHAT_MESSAGE_LIMIT), sources: safeChatSources(reply.sources),
          ...(pages.length ? { pages } : {}), ...(reply.toCheck === true ? { toCheck: true as const } : {}),
        };
        setTurns(current => current.map((turn, index) => index === current.length - 1 ? { ...turn, reply: answered } : turn));
        saveToAccount(mark, "chat", conversationId(), fitChatTurns([{ question: question.trim(), reply: answered }]));
      } else setError(copy.unavailable);
    } catch {
      if (controller.current !== abort) return;
      if (!abort.signal.aborted) setError(copy.unavailable);
    } finally {
      if (controller.current === abort) {
        controller.current = null; setBusy(false);
        if (window.matchMedia("(pointer: fine)").matches) input.current?.focus();
      }
    }
  }

  function submit(event: FormEvent) { event.preventDefault(); void ask(draft); }
  function cancel() {
    const active = controller.current;
    if (!active) return;
    controller.current = null; active.abort();
    setBusy(false); setError(""); setDraft(current => current || turns.at(-1)?.question || "");
    setTurns(current => current.slice(0, -1));
  }
  function clear(end = false) {
    const active = controller.current;
    controller.current = null; active?.abort();
    setShowLatest(false); setTurns([]); setError(""); setDraft(""); setBusy(false); setRestored(false);
    forgetTabChat();
    if (end) router.push("/#analyzer"); else input.current?.focus();
  }
  const retryQuestion = turns.at(-1)?.reply ? null : turns.at(-1)?.question;
  const lastReply = turns.at(-1)?.reply;

  return (
    <section className="chat-workspace" data-focus={expanded} aria-labelledby="chat-heading">
      <div className="chat-toolbar">
        <Link href="/#analyzer" aria-label={copy.check} title={copy.check} className="focus-ring">
          <ArrowLeft size={19} aria-hidden="true" />
        </Link>
        <h1 id="chat-heading">{copy.title}</h1>
        <button type="button" disabled={!ready || (!turns.length && !draft)} aria-label={copy.clear}
          title={copy.clear} onClick={() => clear()} className="focus-ring">
          <SquarePen size={17} aria-hidden="true" /><span>{copy.clear}</span>
        </button>
        <button type="button" aria-label={copy.end} title={copy.end} onClick={() => clear(true)} className="focus-ring">
          <LogOut size={17} aria-hidden="true" /><span>{copy.end}</span>
        </button>
        <button type="button" className="expand-chat focus-ring" aria-label={focusLabel}
          title={focusLabel} onClick={() => setExpanded(value => !value)}>
          {expanded ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
        </button>
      </div>
      <div className={`chat-panel${turns.length ? "" : " chat-welcome"}`}>
        {!turns.length ? (
          <div className="chat-intro">
            <h2>{copy.emptyTitle}</h2>
            <p>{copy.emptyText}</p>
          </div>
        ) : null}
        <div ref={thread} role="log" aria-label={copy.assistant} aria-live="polite" tabIndex={turns.length ? 0 : -1}
          className="chat-thread focus-ring"
          onScroll={({ currentTarget }) => {
            setShowLatest(currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop > 100);
          }}>
          {restored ? <p role="status" className="mb-4 text-center text-xs text-muted">{copy.restored}</p> : null}
          {turns.length ? (
            <div className="space-y-9">
              {turns.map((turn, index) => (
                <div key={index} className="chat-turn">
                  <div className="chat-question">
                    <p className="sr-only">{copy.you}</p>
                    <p className="text-base leading-relaxed break-words whitespace-pre-wrap">{turn.question}</p>
                  </div>
                  {turn.reply ? (
                    <article ref={index === turns.length - 1 ? latestReply : undefined} className="chat-answer">
                      <p className="chat-answer-label mb-3 flex items-center gap-2 text-sm font-semibold text-brand">
                        {copy.assistant}
                      </p>
                      <Answer reply={turn.reply} />
                      {turn.reply.pages?.length ? (
                        <div className="chat-pages">
                          {turn.reply.pages.map(page => (
                            <Link key={page} href={CHAT_PAGES[page]} className="focus-ring"
                              onClick={event => {
                                // A new tab would not see the text, and it would wait here instead.
                                if (page === "check" && turn.reply?.toCheck && !event.ctrlKey && !event.metaKey && !event.shiftKey) saveCheckDraft(turn.question);
                              }}>
                              {page === "check" && turn.reply?.toCheck ? copy.checkThis : chatPageLabel(page, locale)}
                              <ArrowRight size={16} aria-hidden="true" />
                            </Link>
                          ))}
                        </div>
                      ) : null}
                      {turn.reply.sources.length ? (
                        <details className="mt-4 border-t border-line pt-1">
                          <summary className="focus-ring min-h-11 cursor-pointer rounded-lg py-3 text-sm font-semibold text-brand">
                            <Globe2 aria-hidden="true" size={15} className="mr-2 inline-block" />{copy.sources}
                            <span className="ml-1 rounded-md bg-brand-soft px-2 py-0.5 text-xs">{turn.reply.sources.length}</span>
                          </summary>
                          <div className="grid gap-2 pb-2 sm:grid-cols-2">
                            {turn.reply.sources.map((source, number) => (
                              <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer"
                                className="focus-ring flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface p-3 text-sm text-ink hover:border-brand">
                                <span className="font-bold text-brand">[{number + 1}]</span>
                                <span className="min-w-0 flex-1 break-words">{source.title}</span>
                                <ExternalLink size={14} aria-hidden="true" className="shrink-0" />
                              </a>
                            ))}
                          </div>
                        </details>
                      ) : null}
                      <CopyAnswer text={turn.reply.text} />
                    </article>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          {busy ? (
            <p role="status" className="mt-5 flex items-center gap-2 text-sm text-muted">
              <span aria-hidden="true" className="typing"><i /><i /><i /></span>{copy.thinking}
            </p>
          ) : null}
          {error ? (
            <div role="alert" className="mt-5 rounded-xl border border-mixed/30 bg-mixed-soft p-4 text-sm leading-relaxed text-ink">
              <p>{error}</p>
              {retryQuestion ? (
                <button type="button" onClick={() => void ask(retryQuestion, true)}
                  className="focus-ring mt-2 min-h-11 rounded-lg px-3 font-bold underline">
                  {copy.retry}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <form onSubmit={submit} className="chat-composer">
          {showLatest && turns.length ? (
            <button className="jump-latest focus-ring" type="button" aria-label={controls[locale].last}
              onClick={() => thread.current?.scrollTo({ top: thread.current.scrollHeight, behavior: "auto" })}>
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          ) : null}
          {lastReply && !lastReply.toCheck && !busy ? (
            <div className="chat-followups mb-2 flex flex-wrap gap-2">
              {[[copy.more, copy.moreQuestion], [copy.explain, copy.explainQuestion]].map(([label, question]) => (
                <button key={label} type="button" onClick={() => { setDraft(question); input.current?.focus(); }}
                  className="focus-ring followup">
                  {label} <span aria-hidden="true">↗</span>
                </button>
              ))}
            </div>
          ) : null}
          <AgreementTick onAgreed={() => input.current?.focus()} />
          <div className="composer-box">
            <textarea ref={input} disabled={!ready} aria-label={copy.input} aria-describedby="chat-keys" placeholder={copy.placeholder} value={draft}
              maxLength={CHAT_MESSAGE_LIMIT} rows={1} onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  event.preventDefault();
                  void ask(draft);
                }
              }}
              className="block min-h-11 w-full resize-none px-1 py-2 text-base leading-relaxed outline-none placeholder:text-muted"
            />
            <div className="composer-actions">
              <span className="ml-auto hidden text-xs text-muted tabular-nums sm:block">{draft.length} / {CHAT_MESSAGE_LIMIT}</span>
              {busy ? (
                <button key="stop" type="button" aria-label={copy.stop} title={copy.stop} onClick={cancel}
                  className="focus-ring grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-page hover:bg-ink/90">
                  <Square size={16} aria-hidden="true" />
                </button>
              ) : (
                <button key="send" type="submit" aria-label={copy.send} title={copy.send} disabled={!ready || !draft.trim()}
                  className="focus-ring send-message">
                  <span className="hidden sm:inline">{copy.send}</span><ArrowUp size={20} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <div className="chat-hints">
            <p id="chat-keys"><span className="hidden sm:inline">{copy.keyboard}</span><span className="sm:hidden">{copy.hint}</span></p>
            <p className="shrink-0 tabular-nums sm:hidden">{draft.length} / {CHAT_MESSAGE_LIMIT}</p>
          </div>
        </form>
        {!turns.length ? (
          <div className="chat-prompts">
            {copy.prompts.map(prompt => (
              <button key={prompt} type="button" disabled={!ready} className="focus-ring"
                onClick={() => { setDraft(prompt); input.current?.focus(); }}>
                <ArrowUpLeft size={16} aria-hidden="true" /> {prompt}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <details className="chat-privacy relative mt-2 shrink-0 text-xs text-muted">
        <summary className="focus-ring cursor-pointer rounded-lg py-2 text-center hover:text-ink">
          <ShieldCheck aria-hidden="true" size={14} className="mr-1 inline-block" />
          {copy.details}<span className="chat-caution"> · {copy.caution}</span>
        </summary>
        <div className="absolute right-0 bottom-full left-0 z-20 mb-2 max-h-[40dvh] overflow-auto rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed shadow-[var(--shadow-raised)]">
          <p className="chat-caution-compact mb-2 text-ink">{copy.caution}</p>
          <p>{copy.privacy}</p>
          {cloudHistory !== "off" ? <p className="mt-2 text-ink">{accountCopy[locale][cloudHistory === "full" ? "fullNote" : "chatNote"]}</p> : null}
          <p className="mt-2">{copy.resetLanguage}</p>
          <a href="https://t.me/RuFact_bot" target="_blank" rel="noopener noreferrer"
            className="focus-ring mt-2 inline-flex min-h-11 items-center gap-2 font-semibold text-ink">
            {copy.telegram}<ExternalLink aria-hidden="true" size={14} />
          </a>
        </div>
      </details>
    </section>
  );
}
