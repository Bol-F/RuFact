"use client";

import { Check, ClipboardCopy, ExternalLink, MessageSquareText, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { checkResultCopy } from "#src/modules/verification/copy/check-result-copy.ts";
import { copyText } from "#src/shared/client/copy-text.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { useCloseBeside } from "#src/shared/ui/useCloseBeside.ts";

const GITHUB_ISSUE_URL = "https://github.com/Bol-F/True-or-False/issues/new";
const MIN_MESSAGE_LENGTH = 10;
const MAX_MESSAGE_LENGTH = 600;

interface FeedbackContextInfo {
  source?: "header" | "footer" | "result";
  summary?: string;
}

interface FeedbackContextValue {
  openFeedback: (info?: FeedbackContextInfo) => void;
}

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

function buildIssueUrl(category: string, message: string, summary: string, labels: { issue: string; message: string; context: string; privacy: string }) {
  const title = `[${labels.issue}] ${category}`;
  const body = [
    `## ${labels.message}`,
    message.trim(),
    summary ? `\n## ${labels.context}\n${summary}` : "",
    `\n---\n${labels.privacy}`,
  ]
    .filter(Boolean)
    .join("\n");
  const params = new URLSearchParams({ title, body });
  return `${GITHUB_ISSUE_URL}?${params.toString()}`;
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const { locale } = useLanguage();
  const labels = useMemo(() => locale === "uz"
    ? { issue: "Fikr-mulohaza", messageHeading: "Fikr bildirish", description: "Muammo yoki taklifni yozing. Tekshirilgan asl matn avtomatik qo‘shilmaydi.", close: "Fikr bildirish oynasini yopish", topic: "Mavzu", message: "Xabar", placeholder: "Masalan: tugma ishlamadi yoki izoh tushunarsiz bo‘ldi…", github: "GitHub formasini ochish", copied: "Nusxalandi", copy: "Nusxalash", copiedStatus: "Xabar buferga nusxalandi.", publicStatus: "GitHub ommaviy formani ochadi. Yuborishdan oldin mazmunini tekshiring.", context: "Natija konteksti", privacy: "Tahlil qilinayotgan asl matn avtomatik qo‘shilmadi.", categories: { suggestion: "Taklif", interface: "Interfeys xatosi", result: "Natija xatosi", model: "Model haqida savol" } }
    : locale === "en"
      ? { issue: "Feedback", messageHeading: "Feedback", description: "Describe a problem or idea. The original checked text is not added automatically.", close: "Close feedback", topic: "Topic", message: "Message", placeholder: "For example: a button did not work or an explanation was unclear…", github: "Open GitHub form", copied: "Copied", copy: "Copy", copiedStatus: "The message was copied to the clipboard.", publicStatus: "GitHub will open a public form. Review the content before submitting.", context: "Result context", privacy: "The original analyzed text was not added automatically.", categories: { suggestion: "Suggestion", interface: "Interface issue", result: "Result issue", model: "Question about the model" } }
      : { issue: "Обратная связь", messageHeading: "Обратная связь", description: "Опишите проблему или идею. Исходный текст проверки не добавляется.", close: "Закрыть обратную связь", topic: "Тема", message: "Сообщение", placeholder: "Например: кнопка не сработала или объяснение было непонятным…", github: "Открыть форму на GitHub", copied: "Скопировано", copy: "Скопировать", copiedStatus: "Сообщение скопировано в буфер обмена.", publicStatus: "GitHub откроет публичную форму. Проверьте содержимое перед отправкой.", context: "Контекст результата", privacy: "Исходный анализируемый текст не добавлен автоматически.", categories: { suggestion: "Предложение", interface: "Ошибка интерфейса", result: "Ошибка результата", model: "Вопрос о модели" } }, [locale]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [category, setCategory] = useState<keyof typeof labels.categories>("suggestion");
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState("");
  const [copySucceeded, setCopySucceeded] = useState(false);

  const closeFeedback = useCallback(() => setIsOpen(false), []);
  const closeBeside = useCloseBeside(closeFeedback);
  const openFeedback = useCallback((info: FeedbackContextInfo = {}) => {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSummary(info.summary ?? "");
    // A report from a result is about that result; other entry points start neutral.
    setCategory(info.source === "result" ? "result" : "suggestion");
    setMessage("");
    setCopySucceeded(false);
    setIsOpen(true);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    // Move focus in the same task that opens or closes the dialog. A requestAnimationFrame
    // callback ran a frame later and overrode focus the user had already moved.
    if (isOpen && !dialog.open) {
      dialog.showModal();
      messageRef.current?.focus();
    } else if (!isOpen && dialog.open) {
      dialog.close();
      returnFocusRef.current?.focus();
    }
  }, [isOpen]);

  const issueUrl = useMemo(
    () => buildIssueUrl(labels.categories[category], message, summary, {
      issue: labels.issue,
      message: labels.message,
      context: labels.context,
      privacy: labels.privacy,
    }),
    [category, labels, message, summary],
  );
  const contextValue = useMemo(() => ({ openFeedback }), [openFeedback]);
  const isReady = message.trim().length >= MIN_MESSAGE_LENGTH;
  const minimumHint = {
    uz: `Kamida ${MIN_MESSAGE_LENGTH} ta belgi`,
    ru: `Минимум ${MIN_MESSAGE_LENGTH} символов`,
    en: `At least ${MIN_MESSAGE_LENGTH} characters`,
  }[locale];

  async function handleCopy() {
    const copied = await copyText(
      `${labels.categories[category]}\n\n${message.trim()}${summary ? `\n\n${summary}` : ""}`,
    );
    setCopySucceeded(copied);
  }

  function handleNativeClose() {
    setIsOpen(false);
    // The close event arrives in a later task, after the user may have moved on. Return focus
    // only if a close that bypassed closeFeedback left it nowhere.
    if (document.activeElement === document.body) returnFocusRef.current?.focus();
  }

  return (
    <FeedbackContext.Provider value={contextValue}>
      {children}
      <dialog
        ref={dialogRef}
        aria-labelledby="feedback-title"
        aria-describedby="feedback-description"
        onCancel={(event) => {
          event.preventDefault();
          closeFeedback();
        }}
        onClose={handleNativeClose}
        {...closeBeside}
        className="fixed inset-0 m-0 hidden h-[100dvh] max-h-none w-screen max-w-none items-center justify-center bg-transparent p-3 text-ink open:flex backdrop:backdrop-blur-sm"
      >
        <section className="max-h-full w-full max-w-[560px] overflow-y-auto overscroll-contain rounded-[22px] border border-line bg-surface shadow-[var(--shadow-raised)]">
          <header className="flex items-center justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-7">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                <MessageSquareText size={22} aria-hidden="true" />
              </span>
              <h2 id="feedback-title" className="text-xl leading-tight font-bold tracking-tight text-ink sm:text-2xl">
                {labels.messageHeading}
              </h2>
            </div>
            <button
              type="button"
              onClick={closeFeedback}
              className="focus-ring grid size-11 shrink-0 place-items-center rounded-xl text-muted hover:bg-sunken hover:text-ink"
              aria-label={labels.close}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <p id="feedback-description" className="mt-4 px-5 text-sm leading-relaxed text-muted sm:px-7">
            {labels.description}
          </p>

          <div className="grid gap-5 p-5 sm:p-7">
            <label className="grid gap-2 text-sm font-semibold text-ink">
              {labels.topic}
              <select
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value as keyof typeof labels.categories);
                  setCopySucceeded(false);
                }}
                className="focus-ring min-h-12 w-full min-w-0 rounded-xl border border-field bg-sunken focus:bg-surface px-3 text-base font-normal text-ink"
              >
                {Object.entries(labels.categories).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>

            {summary ? (
              <div className="rounded-xl bg-brand-soft px-4 py-3 text-sm leading-snug text-ink" data-feedback-context>
                <p className="font-semibold text-muted">{checkResultCopy[locale].feedbackContext}</p>
                <p className="mt-0.5 [overflow-wrap:anywhere]">{summary}</p>
              </div>
            ) : null}

            <div className="grid gap-2">
              <label htmlFor="feedback-message" className="text-sm font-semibold text-ink">{labels.message}</label>
              <textarea
                id="feedback-message"
                aria-describedby="feedback-count"
                ref={messageRef}
                value={message}
                maxLength={MAX_MESSAGE_LENGTH}
                rows={4}
                onChange={(event) => {
                  setMessage(event.target.value);
                  setCopySucceeded(false);
                }}
                placeholder={labels.placeholder}
                className="focus-ring min-h-24 w-full resize-y rounded-xl border border-field bg-sunken focus:bg-surface p-3 text-base leading-relaxed text-ink"
              />
              <p id="feedback-count" className="flex justify-between gap-2 text-xs text-muted">
                <span>{minimumHint}</span>
                <span className="tabular-nums">{message.length} / {MAX_MESSAGE_LENGTH}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-line bg-page px-5 pt-5 sm:flex-row sm:px-7">
            <a
              href={issueUrl}
              target="_blank"
              rel="noreferrer"
              aria-disabled={!isReady}
              onClick={(event) => {
                if (!isReady) event.preventDefault();
              }}
              className={`focus-ring inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-center text-sm font-semibold ${
                isReady
                  ? "bg-primary text-primary-ink shadow-[var(--shadow)] hover:bg-primary/90"
                  : "cursor-not-allowed bg-brand-soft text-brand"
              }`}
            >
              {labels.github}
              <ExternalLink size={15} aria-hidden="true" />
            </a>
            <button
              type="button"
              onClick={handleCopy}
              disabled={!isReady}
              className="focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink enabled:hover:bg-sunken disabled:cursor-not-allowed disabled:opacity-45"
            >
              {copySucceeded ? <Check size={15} aria-hidden="true" /> : <ClipboardCopy size={15} aria-hidden="true" />}
              {copySucceeded ? labels.copied : labels.copy}
            </button>
          </div>

          <p className="bg-page px-5 pt-3 pb-5 text-xs leading-relaxed text-muted sm:px-7 sm:pb-7" role="status">
            {copySucceeded
              ? labels.copiedStatus
              : labels.publicStatus}
          </p>
        </section>
      </dialog>
    </FeedbackContext.Provider>
  );
}

export function useFeedback() {
  const context = useContext(FeedbackContext);
  if (!context) throw new Error("useFeedback must be used inside FeedbackProvider");
  return context;
}
