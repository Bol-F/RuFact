"use client";

import { ArrowUp, ArrowLeft, ExternalLink, Globe2, LoaderCircle, ArrowUpRight, BookOpen, Landmark, Newspaper, ShieldCheck, Square, RotateCcw, Sparkles, LogOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState, type FormEvent } from "react";
import { useLanguage } from "./LanguageProvider";
import { usePreferences } from "./PreferencesProvider";
import { TopicControl } from "./TopicControl";
import type { SearchTopic } from "@/lib/search-topics";
import { chatCopy } from "@/lib/chat-copy";
import { CHAT_MESSAGE_LIMIT, recentChatMessages, safeChatSources, type ChatMessage, type ChatReply } from "@/lib/chat";
import { CHAT_SESSION_KEY, VISIBLE_TURN_LIMIT, parseChatSession, serializeChatSession, type ChatTurn } from "@/lib/chat-session";

function Answer({ reply }: { reply: Extract<ChatReply, { status: "complete" }> }) {
  // Text nodes only; turn real citation numbers into safe links, never render AI HTML.
  return <p className="whitespace-pre-wrap break-words text-base leading-relaxed">{reply.text.split(/(\[\d+\])/g).map((part, index) => {
    const number = /^\[(\d+)\]$/.exec(part);
    const source = number ? reply.sources[Number(number[1]) - 1] : undefined;
    return source ? <a key={index} href={source.url} target="_blank" rel="noopener noreferrer" aria-label={`${part} ${source.title}`} className="focus-ring rounded text-brand underline decoration-brand/40 underline-offset-4">{part}</a> : part;
  })}</p>;
}

export function AiChat() {
  const { locale } = useLanguage();
  const { preferences } = usePreferences();
  const [topicOverride, setTopicOverride] = useState<{ base: SearchTopic; value: SearchTopic } | null>(null);
  const topic = topicOverride?.base === preferences.topic ? topicOverride.value : preferences.topic;
  const router = useRouter();
  const copy = chatCopy[locale];
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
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
    const completed = retry ? turns.slice(0, -1) : turns;
    const history: ChatMessage[] = completed.flatMap(turn => turn.reply ? [{ role: "user", content: turn.question }, { role: "assistant", content: turn.reply.text }] : []);
    const messages = recentChatMessages([...history, { role: "user", content: question.trim() }]);
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true); setError(""); setDraft(""); setRestored(false);
    setTurns([...completed.filter(turn => turn.reply), { question: question.trim() }].slice(-VISIBLE_TURN_LIMIT));
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages, locale, ...(topic !== "general" ? { topic } : {}) }), signal: AbortSignal.any([abort.signal, AbortSignal.timeout(35_000)]) });
      const reply = await response.json() as ChatReply;
      if (controller.current !== abort) return;
      if (!response.ok || reply.status !== "complete") {
        setError(reply.status === "unavailable" && reply.reason === "limited" ? copy.limited : reply.status === "unavailable" && reply.reason === "not-configured" ? copy.notConfigured : copy.unavailable);
      } else if (typeof reply.text === "string" && Array.isArray(reply.sources)) {
        setTurns(current => current.map((turn, index) => index === current.length - 1 ? { ...turn, reply: { ...reply, text: reply.text.slice(0, CHAT_MESSAGE_LIMIT), sources: safeChatSources(reply.sources) } } : turn));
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
    setTurns([]); setError(""); setDraft(""); setBusy(false); setRestored(false);
    try { sessionStorage.removeItem(CHAT_SESSION_KEY); } catch { /* Optional storage. */ }
    if (end) router.push("/#analyzer"); else input.current?.focus();
  }
  const retryQuestion = turns.at(-1)?.reply ? null : turns.at(-1)?.question;
  const lastReply = turns.at(-1)?.reply;

  return (
    <section className="chat-workspace" aria-labelledby="chat-heading">
      <div className="chat-toolbar flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          <Link href="/#analyzer" aria-label={copy.check} title={copy.check}
            className="focus-ring grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-surface text-ink hover:border-brand hover:text-brand">
            <ArrowLeft size={18} aria-hidden="true" />
          </Link>
          <div className="min-w-0">
            <h1 id="chat-heading" className="text-base leading-tight font-bold tracking-tight sm:text-xl">{copy.title}</h1>
            <p className="mt-1 hidden text-sm text-muted sm:block">{copy.eyebrow}</p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <button type="button" disabled={!ready || !turns.length} aria-label={copy.clear} title={copy.clear} onClick={() => clear()}
            className="focus-ring flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface text-sm font-semibold enabled:hover:border-brand enabled:hover:text-brand disabled:opacity-50 md:px-4">
            <RotateCcw size={17} aria-hidden="true" /><span className="hidden md:inline">{copy.clear}</span>
          </button>
          <button type="button" aria-label={copy.end} title={copy.end} onClick={() => clear(true)}
            className="focus-ring flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-muted hover:bg-surface hover:text-ink md:px-4">
            <LogOut size={17} aria-hidden="true" /><span className="hidden md:inline">{copy.end}</span>
          </button>
        </div>
      </div>

      <div className="chat-panel flex min-h-0 flex-1 flex-col rounded-[22px] border border-line bg-surface shadow-[var(--shadow)]">
        <div ref={thread} role="log" aria-label={copy.assistant} aria-live="polite" tabIndex={0}
          className="focus-ring min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-t-[22px] p-4 sm:p-6">
          {restored ? <p role="status" className="mb-4 text-center text-xs text-muted">{copy.restored}</p> : null}
          {!turns.length ? (
            <div className="chat-intro mx-auto flex min-h-full flex-col items-center justify-center text-center">
              <div className="chat-emblem" aria-hidden="true"><Sparkles size={30} strokeWidth={1.8} /></div>
              <h2 className="mt-6 text-balance">{copy.emptyTitle}</h2>
              <p className="mt-2 max-w-lg text-sm leading-relaxed text-pretty text-muted sm:text-base">{copy.emptyText}</p>
              <div className="chat-prompts grid w-full max-w-3xl gap-2 sm:grid-cols-3 sm:gap-3">
                {copy.prompts.map((prompt, index) => {
                  const Icon = [BookOpen, Landmark, Newspaper][index] ?? BookOpen;
                  return (
                    <button key={prompt} type="button" disabled={!ready} onClick={() => { setDraft(prompt); input.current?.focus(); }}
                      className="chat-prompt focus-ring group grid w-full items-center gap-3 rounded-2xl border border-line bg-sunken p-3 text-left text-sm font-medium text-ink transition-colors hover:border-brand hover:bg-brand-soft sm:p-4">
                      <Icon size={20} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
                      <span>{prompt}</span>
                      <ArrowUpRight className="justify-self-end text-muted group-hover:text-brand" size={17} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-9">
              {turns.map((turn, index) => (
                <div key={index} className="space-y-6">
                  <div className="chat-question ml-auto w-fit max-w-[92%] rounded-[18px] rounded-br-md bg-brand px-4 py-3 text-brand-ink sm:max-w-[80%]">
                    <p className="mb-1 text-xs font-semibold text-brand-ink">{copy.you}</p>
                    <p className="text-base leading-relaxed break-words whitespace-pre-wrap">{turn.question}</p>
                  </div>
                  {turn.reply ? (
                    <article ref={index === turns.length - 1 ? latestReply : undefined} className="chat-answer max-w-full rounded-[18px] rounded-tl-md bg-sunken p-4 text-ink sm:max-w-[90%] sm:p-5">
                      <p className="chat-answer-label mb-3 flex items-center gap-2 text-sm font-semibold text-brand">
                        <Sparkles aria-hidden="true" size={17} />{copy.assistant}
                      </p>
                      <Answer reply={turn.reply} />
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
                    </article>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          {busy ? (
            <p role="status" className="mt-5 flex items-center gap-2 text-sm text-muted">
              <LoaderCircle aria-hidden="true" className="shrink-0 animate-spin" size={17} />{copy.thinking}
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

        <form onSubmit={submit} className="chat-composer shrink-0 px-3 pb-3 sm:px-6 sm:pb-4">
          {lastReply && !busy ? (
            <div className="chat-followups mb-2 flex flex-wrap gap-2">
              {[[copy.more, copy.moreQuestion], [copy.explain, copy.explainQuestion]].map(([label, question]) => (
                <button key={label} type="button" onClick={() => { setDraft(question); input.current?.focus(); }}
                  className="focus-ring min-h-11 rounded-xl bg-brand-soft px-3 text-xs font-semibold text-brand hover:underline">
                  {label} <span aria-hidden="true">↗</span>
                </button>
              ))}
            </div>
          ) : null}
          <div className="rounded-[18px] border border-field bg-surface p-2 has-[textarea:focus]:border-brand has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-brand sm:p-3">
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
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
              <TopicControl value={topic} onChange={value => setTopicOverride({ base: preferences.topic, value })} disabled={busy} />
              <span className="ml-auto hidden text-xs text-muted tabular-nums sm:block">{draft.length} / {CHAT_MESSAGE_LIMIT}</span>
              {busy ? (
                <button key="stop" type="button" aria-label={copy.stop} title={copy.stop} onClick={cancel}
                  className="focus-ring grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-page hover:bg-ink/90">
                  <Square size={16} aria-hidden="true" />
                </button>
              ) : (
                <button key="send" type="submit" aria-label={copy.send} title={copy.send} disabled={!ready || !draft.trim()}
                  className="focus-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand text-sm font-semibold text-brand-ink enabled:hover:bg-brand/90 disabled:opacity-50 sm:px-4">
                  <span className="hidden sm:inline">{copy.send}</span><ArrowUp size={20} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <div className="chat-hints mt-3 flex justify-between gap-2 px-2 text-xs text-muted">
            <p id="chat-keys"><span className="hidden sm:inline">{copy.keyboard}</span><span className="sm:hidden">{copy.hint}</span></p>
            <p className="shrink-0 tabular-nums sm:hidden">{draft.length} / {CHAT_MESSAGE_LIMIT}</p>
          </div>
        </form>
      </div>
      <details className="chat-privacy relative mt-2 shrink-0 text-xs text-muted">
        <summary className="focus-ring cursor-pointer rounded-lg py-2 text-center hover:text-ink">
          <ShieldCheck aria-hidden="true" size={14} className="mr-1 inline-block" />
          {copy.details}<span className="chat-caution"> · {copy.caution}</span>
        </summary>
        <div className="absolute right-0 bottom-full left-0 z-20 mb-2 max-h-[40dvh] overflow-auto rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed shadow-[var(--shadow-raised)]">
          <p className="chat-caution-compact mb-2 text-ink">{copy.caution}</p>
          <p>{copy.privacy}</p>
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
