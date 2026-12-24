"use client";

import { LoaderCircle, Paperclip, Trash2 } from "lucide-react";
import { DOCUMENT_ACCEPT } from "#src/modules/documents/client/document-upload.ts";
import { AgreementTick } from "#src/modules/privacy/ui/AgreementTick.tsx";
import { TopicControl } from "./TopicControl.tsx";
import type { SearchTopic } from "#src/shared/search-topics.ts";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";

interface TextAnalyzerProps {
  text: string;
  canClear: boolean;
  isLoading: boolean;
  isExtracting: boolean;
  validationMessage: string | null;
  documentMessage: { kind: "success" | "warning" | "error"; text: string } | null;
  topic: SearchTopic;
  onTopicChange: (topic: SearchTopic) => void;
  onTextChange: (value: string) => void;
  onDocumentSelect: (file: File) => void;
  onClear: () => void;
  onSubmit: () => void;
  onAgreed: () => void;
}

const MAX_LENGTH = 5000;
export function TextAnalyzer({
  text,
  canClear,
  isLoading,
  isExtracting,
  validationMessage,
  documentMessage,
  topic,
  onTopicChange,
  onTextChange,
  onDocumentSelect,
  onClear,
  onSubmit,
  onAgreed,
}: TextAnalyzerProps) {
  const isBusy = isLoading || isExtracting;
  const { locale, copy } = useLanguage();
  const label = { uz: "Matn kiritish", ru: "Введите текст", en: "Your text" }[locale];

  return (
    <article className="text-analyzer">
      <div className="editor">
        <h2 className="sr-only">
          <label htmlFor="analysis-text">{label}</label>
        </h2>
        <div className="writing-area">
          <textarea
            id="analysis-text"
            aria-label={copy.analyzer.inputLabel}
            value={text}
            maxLength={MAX_LENGTH}
            enterKeyHint="send"
            disabled={isBusy}
            aria-describedby="text-counter text-helper analyzer-source-notice"
            aria-invalid={Boolean(validationMessage)}
            aria-errormessage={validationMessage ? "text-validation" : undefined}
            onChange={(event) => onTextChange(event.target.value)}
            onKeyDown={(event) => {
              // Leave IME confirmation and Shift+Enter to the textarea.
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              event.preventDefault();
              if (!isBusy && !event.repeat) onSubmit();
            }}
            className="focus-ring"
            placeholder={copy.analyzer.placeholder}
          />

          <div className="writing-meta">
            <span id="text-counter">{text.length} / {MAX_LENGTH}</span>
            <button
              type="button" onClick={onClear} disabled={isBusy || !canClear}
              aria-label={copy.analyzer.clearAria} title={copy.analyzer.clear}
              className="clear-text focus-ring"
            >
              <Trash2 size={16} aria-hidden="true" />
              <span>{copy.analyzer.clear}</span>
            </button>
          </div>
        </div>
        {validationMessage ? (
          <p
            id="text-validation"
            aria-live="polite"
            className="pt-2 text-[0.75rem] font-semibold text-contradicted"
          >
            {validationMessage}
          </p>
        ) : null}

        {documentMessage ? (
          <p
            role={documentMessage.kind === "error" ? "alert" : "status"}
            className={`mt-2 text-[0.6875rem] font-semibold leading-[1.45] ${
              documentMessage.kind === "error"
                ? "text-contradicted"
                : documentMessage.kind === "warning"
                  ? "text-mixed"
                  : "text-supported"
            }`}
          >
            {documentMessage.text}
            <span className="mt-1 block font-normal text-muted" id="file-help">
              {copy.analyzer.fileTypes} · {copy.analyzer.filePrivacy}
            </span>
          </p>
        ) : null}
        <AgreementTick onAgreed={onAgreed} />
        <div className="editor-bottom">
          <label className="attach" title={copy.analyzer.fileTypes}>
            {isExtracting ? (
              <LoaderCircle className="animate-spin" size={16} aria-hidden="true" />
            ) : (
              <Paperclip size={16} aria-hidden="true" />
            )}
            {isExtracting ? copy.analyzer.uploading : copy.analyzer.upload}
            <input
              type="file"
              aria-describedby="file-help"
              accept={DOCUMENT_ACCEPT}
              disabled={isBusy}
              aria-label={copy.analyzer.uploadAria}
              className="sr-only"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) onDocumentSelect(file);
                event.currentTarget.value = "";
              }}
            />
          </label>
          {!documentMessage && (
            <span className="file-help" id="file-help">
              {copy.analyzer.fileTypes}<br />{copy.analyzer.filePrivacy}
            </span>
          )}
          <div className="editor-topic">
            <TopicControl value={topic} onChange={onTopicChange} disabled={isBusy} />
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onSubmit}
            aria-describedby="analyzer-source-notice"
            className="analyzer-submit focus-ring"
          >
            {isLoading ? (
              <><LoaderCircle className="animate-spin" size={19} aria-hidden="true" />{copy.analyzer.submitting}</>
            ) : (
              copy.analyzer.submit
            )}
          </button>
        </div>
        <p id="text-helper" className="sr-only">
          {copy.analyzer.helper} {copy.analyzer.helperDesktop}
        </p>
      </div>
    </article>
  );
}
