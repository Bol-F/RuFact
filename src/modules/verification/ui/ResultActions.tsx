"use client";

import { useEffect, useState } from "react";

import type { AnalysisResponse } from "../client/analyze-text.ts";
import { buildAnalysisReport } from "./view-model/analysis-report.ts";
import { checkResultCopy } from "../copy/check-result-copy.ts";
import { copyText } from "#src/shared/client/copy-text.ts";
import { describeVerdict } from "./view-model/verdict-presentation.ts";
import { useFeedback } from "#src/modules/feedback/ui/FeedbackProvider.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

interface ResultActionsProps {
  result: AnalysisResponse;
  analyzedText: string;
  timestamp: string;
  /** Starts over with an empty field. */
  onNewCheck?: () => void;
}

type ActionStatus = "idle" | "copied" | "downloaded" | "shared" | "share-copied" | "error";

function downloadReport(report: string) {
  const blob = new Blob([report], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rufact-${new Date().toISOString().slice(0, 10)}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ResultActions({
  result,
  analyzedText,
  timestamp,
  onNewCheck,
}: ResultActionsProps) {
  const [status, setStatus] = useState<ActionStatus>("idle");
  const { openFeedback } = useFeedback();
  const { locale } = useLanguage();
  const labels = locale === "uz"
    ? { actions: "Natija amallari", copy: "Nusxalash", copyReport: "Hisobotni nusxalash", done: "Tayyor", download: "Yuklash", share: "Ulashish", reportIssue: "Natijadagi xato haqida xabar berish", shareTitle: "RuFact tahlil natijasi", result: "Natija", shared: "Hisobot tizim menyusiga yuborildi.", shareCopied: "Tizim menyusi mavjud emas — hisobot nusxalandi.", copied: "Hisobot buferga nusxalandi.", downloaded: "Matnli hisobot qurilmaga saqlandi.", error: "Amal bajarilmadi. Hisobotni fayl sifatida yuklab oling.", privacy: "Asl matn hisobotga kiradi, lekin RuFact uni avtomatik yubormaydi." }
    : locale === "en"
      ? { actions: "Result actions", copy: "Copy", copyReport: "Copy report", done: "Done", download: "Download", share: "Share", reportIssue: "Report an error in the result", shareTitle: "RuFact analysis result", result: "Result", shared: "The report was sent to the system share menu.", shareCopied: "Sharing is unavailable — the report was copied.", copied: "The report was copied to the clipboard.", downloaded: "The text report was saved to this device.", error: "The action failed. Download the report as a file.", privacy: "The source text is included in the report but is not sent automatically by RuFact." }
      : { actions: "Действия с результатом", copy: "Копировать", copyReport: "Копировать отчёт", done: "Готово", download: "Скачать", share: "Поделиться", reportIssue: "Сообщить об ошибке в результате", shareTitle: "Результат анализа RuFact", result: "Результат", shared: "Отчёт передан в системное меню.", shareCopied: "Системное меню недоступно — отчёт скопирован.", copied: "Отчёт скопирован в буфер обмена.", downloaded: "Текстовый отчёт сохранён на устройство.", error: "Не удалось выполнить действие. Скачайте отчёт файлом.", privacy: "Исходный текст входит в отчёт, но не отправляется RuFact автоматически." };
  const report = buildAnalysisReport({ result, analyzedText, timestamp, locale });
  const verdict = describeVerdict(result, locale);

  useEffect(() => {
    if (status === "idle") return;
    const timeoutId = window.setTimeout(() => setStatus("idle"), 2_500);
    return () => window.clearTimeout(timeoutId);
  }, [status]);

  async function handleCopy() {
    setStatus((await copyText(report)) ? "copied" : "error");
  }

  async function handleShare() {
    if (!navigator.share) {
      setStatus((await copyText(report)) ? "share-copied" : "error");
      return;
    }

    try {
      await navigator.share({
        title: labels.shareTitle,
        text: report,
      });
      setStatus("shared");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus("error");
    }
  }

  const secondary = "focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-1 text-[0.875rem] font-semibold text-brand underline-offset-4 hover:underline";
  return (
    <section
      aria-label={labels.actions}
      className="mt-4 border-t border-line pt-4"
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        {onNewCheck ? (
          <button
            type="button"
            onClick={onNewCheck}
            className="focus-ring mr-1 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 text-[0.875rem] font-semibold text-primary-ink"
          >
            {checkResultCopy[locale].newCheck}
          </button>
        ) : null}
        <button type="button" aria-label={labels.copyReport} onClick={handleCopy} className={secondary}>
          {status === "copied" ? labels.done : <><span className="sm:hidden">{labels.copy}</span><span className="hidden sm:inline">{labels.copyReport}</span></>}
        </button>
        <button
          type="button"
          aria-label={`${labels.download} .txt`}
          onClick={() => {
            downloadReport(report);
            setStatus("downloaded");
          }}
          className={secondary}
        >
          <span>{labels.download} .txt</span>
        </button>
        <button type="button" aria-label={labels.share} onClick={handleShare} className={secondary}>
          {labels.share}
        </button>
        <button
          type="button"
          onClick={() =>
            openFeedback({
              source: "result",
              summary: `${labels.result}: ${verdict.headline} (${verdict.basisLabel}).`,
            })
          }
          className="focus-ring inline-flex min-h-11 items-center rounded-md px-1 text-left text-[0.875rem] font-semibold text-brand underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
        >
          <span className="min-w-0">{labels.reportIssue}</span>
        </button>
      </div>
      <p className="mt-2 min-h-5 text-[0.8125rem] leading-snug text-muted" role="status">
        {status === "shared"
          ? labels.shared
          : status === "share-copied"
            ? labels.shareCopied
            : status === "copied"
              ? labels.copied
              : status === "downloaded"
                ? labels.downloaded
          : status === "error"
            ? labels.error
            : labels.privacy}
      </p>
    </section>
  );
}
