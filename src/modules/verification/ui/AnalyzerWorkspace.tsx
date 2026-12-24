"use client";

import { ShieldCheck } from "lucide-react";

import { startTransition, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAnalysisHistory } from "../client/useAnalysisHistory.ts";
import { accountCopy } from "#src/modules/account/copy/account-copy.ts";
import { cloudHistoryState, saveToAccount, savingMark, subscribeCloudHistory } from "#src/modules/account/client/history-cloud.ts";
import { agreementReady, askForAgreement, NotAgreedError } from "#src/modules/privacy/client/agreement.ts";
import { NOT_AGREED } from "#src/modules/privacy/domain/agreement.ts";
import { AnalysisRequestError, analyzeText } from "../client/analyze-text.ts";
import { getCalculationAnalysis, type AnalysisResponse } from "../domain/analysis.ts";
import { getMockAnalysis } from "../client/demo-analysis.ts";
import type { HistoryItem } from "../client/analysis-history.ts";
import { takeCheckDraft } from "../client/check-draft.ts";
import { extractDocumentText, TooManyUploadsError } from "#src/modules/documents/client/document-upload.ts";
import { tooManyUploads } from "#src/modules/documents/copy/document-copy.ts";
import { localeTags, type AppLocale } from "#src/shared/i18n/i18n.ts";
import { resultStateCopy } from "../copy/result-state-copy.ts";
import { AnalysisResult, retryWaitSeconds, type AnalysisFailure, type AnalysisStatus } from "./AnalysisResult.tsx";
import { TextAnalyzer } from "./TextAnalyzer.tsx";
import { useLanguage } from "#src/shared/ui/LanguageProvider.tsx";
import { usePreferences } from "#src/shared/ui/PreferencesProvider.tsx";
import type { SearchTopic } from "#src/shared/search-topics.ts";
import type { TextLanguage } from "#src/modules/language/domain/detection/text-language.ts";

// The language model behind the detector is about 200 KB, so it loads after
// the page rather than with it.
let detectLanguage: ((text: string) => TextLanguage) | null = null;
async function loadLanguageDetector() {
  detectLanguage ??= (await import("#src/modules/language/domain/detection/text-language.ts")).detectTextLanguage;
  return detectLanguage;
}

/**
 * Whether the text is Uzbek, which is always checked against sources; null
 * while the detector has not loaded or when it fails. Without that hint the
 * request goes out as it is: the server detects the language again and routes
 * Uzbek to sources regardless.
 */
function isUzbekWithLoadedDetector(text: string): boolean | null {
  if (!detectLanguage) return null;
  try {
    return detectLanguage(text) === "uz";
  } catch {
    return null;
  }
}

// A stalled download must not hold the check: the server decides the route anyway.
const DETECTOR_WAIT_MS = 5_000;

/** Loads the detector if needed; null once the check is stopped, the wait runs out or the detector fails. */
function isUzbekText(text: string, signal: AbortSignal) {
  return new Promise<boolean | null>(resolve => {
    if (signal.aborted) {
      resolve(null);
      return;
    }
    const finish = (isUzbek: boolean | null) => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      resolve(isUzbek);
    };
    const stop = () => finish(null);
    const timer = window.setTimeout(stop, DETECTOR_WAIT_MS);
    signal.addEventListener("abort", stop, { once: true });
    loadLanguageDetector().then(() => finish(isUzbekWithLoadedDetector(text)), stop);
  });
}

interface AnalyzerWorkspaceProps {
  geminiConfigured: boolean;
}

interface AnalyzerWorkspaceSessionProps extends AnalyzerWorkspaceProps {
  locale: AppLocale;
  copy: ReturnType<typeof useLanguage>["copy"];
}

function formatTimestamp(date: Date, locale: "uz" | "ru" | "en") {
  // Browser ICU builds can format uz-Latn-UZ differently from Node (e.g. "M11").
  // Use stable Uzbek month names for submitted and restored results.
  if (locale === "uz") {
    const months = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${date.getDate()}-${months[date.getMonth()]}, ${date.getFullYear()}, ${hours}:${minutes}`;
  }
  return new Intl.DateTimeFormat(localeTags[locale], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(date)
    .replace(" г.", "");
}

export function AnalyzerWorkspace({ geminiConfigured }: AnalyzerWorkspaceProps) {
  const { locale, copy } = useLanguage();
  return (
    <AnalyzerWorkspaceSession
      locale={locale}
      copy={copy}
      geminiConfigured={geminiConfigured}
    />
  );
}

function AnalyzerWorkspaceSession({
  geminiConfigured,
  locale,
  copy,
}: AnalyzerWorkspaceSessionProps) {
  const history = useAnalysisHistory();
  const cloudHistory = useSyncExternalStore(subscribeCloudHistory, cloudHistoryState, () => "off");
  const { preferences } = usePreferences();
  const [topicOverride, setTopicOverride] = useState<{ base: SearchTopic; value: SearchTopic } | null>(null);
  const topic = topicOverride?.base === preferences.topic ? topicOverride.value : preferences.topic;
  const [text, setText] = useState("");
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [analyzedText, setAnalyzedText] = useState<string | null>(null);
  const [status, setStatus] = useState<AnalysisStatus>("initial");
  const [analyzedAt, setAnalyzedAt] = useState<Date | null>(null);
  const timestamp = analyzedAt ? formatTimestamp(analyzedAt, locale) : "";
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [error, setError] = useState<AnalysisFailure | null>(null);
  // null while the language detector decides the route.
  const [sourcesRequested, setSourcesRequested] = useState<boolean | null>(true);
  // Every finished check or restore gets a new outcome node, so focus always
  // moves to it even when the result reads the same as the previous one.
  const [outcomeId, setOutcomeId] = useState(0);
  const [isExtracting, setIsExtracting] = useState(false);
  const [documentMessage, setDocumentMessage] = useState<{
    kind: "success" | "warning" | "error";
    text: string;
  } | null>(null);
  const isBusy = status === "loading" || isExtracting;
  const submissionInFlight = useRef(false);
  const requestController = useRef<AbortController | null>(null);
  /** Chosen before the box was ticked. It is read as soon as that is done. */
  const waitingFile = useRef<File | null>(null);

  // A text handed over from the chat waits in the box; the person starts the check.
  useEffect(() => {
    const draft = takeCheckDraft();
    if (draft) startTransition(() => setText(draft));
  }, []);
  // Leaving the page aborts a pending check instead of letting it finish unseen.
  useEffect(() => () => requestController.current?.abort(), []);
  // Fetch the language detector once the page is up, so a check does not wait
  // for it. With source review configured every check uses sources and the
  // detector is never needed here.
  useEffect(() => {
    if (!geminiConfigured) void loadLanguageDetector().catch(() => undefined);
  }, [geminiConfigured]);

  const handleCancel = useCallback(() => {
    requestController.current?.abort();
  }, []);

  const handleTextChange = (value: string) => {
    setText(value);
    setDocumentMessage(null);
    if (value.trim()) {
      setValidationMessage(null);
    }
  };

  const handleClear = () => {
    if (isBusy) return;
    setText("");
    setValidationMessage(null);
    setDocumentMessage(null);
    setResult(null);
    setAnalyzedText(null);
    setAnalyzedAt(null);
    setStatus("initial");
    setError(null);
    // The Clear button becomes disabled once there is nothing to clear, and the
    // result's own "New check" button disappears; keep focus in the analyzer.
    requestAnimationFrame(() => document.getElementById("analysis-text")?.focus());
  };

  const handleDocumentSelect = async (file: File) => {
    waitingFile.current = file;
    if (!await agreementReady() || waitingFile.current !== file) return;
    waitingFile.current = null;
    setIsExtracting(true);
    setDocumentMessage(null);
    setValidationMessage(null);
    // A previous failure stays on screen: it still describes the last check,
    // and a pending Retry-After wait must not be dropped by a new document.

    try {
      const extractedDocument = await extractDocumentText(file);
      setText(extractedDocument.text);
      setDocumentMessage({
        kind: extractedDocument.truncated ? "warning" : "success",
        text: extractedDocument.truncated
          ? `${extractedDocument.fileName}: ${extractedDocument.originalCharacters.toLocaleString(localeTags[locale])} ${copy.analyzer.extractedTruncated}`
          : `${extractedDocument.fileName}: ${copy.analyzer.extracted}${extractedDocument.pages ? ` (${extractedDocument.pages})` : ""}. ${copy.analyzer.extractedEditable}`,
      });
      window.requestAnimationFrame(() =>
        document.getElementById("analysis-text")?.focus(),
      );
    } catch (error) {
      if (error instanceof NotAgreedError) {
        waitingFile.current = file;
        askForAgreement();
        return;
      }
      setDocumentMessage({
        kind: "error",
        text: error instanceof TooManyUploadsError
          ? error.opens ? tooManyUploads[locale].until(error.opens) : tooManyUploads[locale].soon
          : error instanceof Error
            ? error.message
            : copy.analyzer.readError,
      });
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSubmit = async () => {
    // The ref closes the gap before React commits the loading/disabled state.
    // Keyboard and pointer submission share the same in-flight request guard.
    if (isBusy || submissionInFlight.current) return;
    // Honour the server's Retry-After for every way of submitting, not only the
    // retry button: show the waiting panel instead of sending another request.
    if (status === "error" && retryWaitSeconds(error, Date.now()) > 0) {
      document.querySelector<HTMLElement>(".analysis-result [data-error-kind]")?.focus();
      return;
    }
    const normalizedText = text.trim();

    if (!normalizedText) {
      setValidationMessage(copy.analyzer.required);
      document.getElementById("analysis-text")?.focus();
      return;
    }

    submissionInFlight.current = true;
    if (!await agreementReady()) {
      submissionInFlight.current = false;
      return;
    }
    const mark = savingMark();
    setValidationMessage(null);
    setError(null);
    setText(normalizedText);
    // The detector has usually loaded by now, so the pending state names the
    // right path at once. If not, the check is already busy and can be stopped
    // while it loads, and the pending state names no path until it is known.
    let useGemini = geminiConfigured || isUzbekWithLoadedDetector(normalizedText);
    setSourcesRequested(useGemini);
    setStatus("loading");
    const controller = new AbortController();
    requestController.current = controller;

    try {
      if (useGemini === null) {
        useGemini = await isUzbekText(normalizedText, controller.signal);
        if (useGemini !== null) setSourcesRequested(useGemini);
      }
      // analyzeText sends nothing when the check was cancelled or the page left meanwhile.
      const nextResult = await analyzeText(normalizedText, {
        useGemini: useGemini === true,
        locale,
        signal: controller.signal,
        ...(topic !== "general" ? { topic } : {}),
      });
      const analyzedAt = new Date();
      setResult(nextResult);
      setAnalyzedText(normalizedText);
      setAnalyzedAt(analyzedAt);
      setStatus("success");
      setOutcomeId(id => id + 1);

      saveToAccount(mark, "check", crypto.randomUUID(), normalizedText);
      history.add({
        source: "user",
        status: "success",
        text: normalizedText,
        // Source conclusions and their evidence are not retained by compact local history.
        // Do not later turn a source contradiction into the underlying ML REAL score.
        label: nextResult.geminiReview?.status === "complete" ? "UNSURE" : nextResult.label,
        confidence: nextResult.geminiReview?.status === "complete" ? 0 : nextResult.confidence,
        analyzedAt,
        meta: {
          engine: nextResult.geminiReview?.status === "complete" ? "unavailable" : nextResult.meta?.engine ?? "external-model",
          version: nextResult.geminiReview?.status === "complete" ? "source-review-not-retained" : nextResult.meta?.engineVersion ?? "external-api",
          ...(nextResult.meta?.language ? { language: nextResult.meta.language } : {}),
        },
      });
    } catch (caught) {
      if (caught instanceof AnalysisRequestError && caught.status === NOT_AGREED.status) {
        setStatus(result ? "success" : "initial");
        askForAgreement();
        return;
      }
      setError({
        kind: caught instanceof AnalysisRequestError ? caught.kind : "unavailable",
        retryAfterSeconds: caught instanceof AnalysisRequestError ? caught.retryAfterSeconds : null,
        occurredAt: Date.now(),
      });
      setStatus("error");
      setOutcomeId(id => id + 1);
    } finally {
      if (requestController.current === controller) requestController.current = null;
      submissionInFlight.current = false;
    }
  };

  /** Whatever waited for the tick goes on. A check does not start by itself: the person presses the button again. */
  const handleAgreed = () => {
    if (waitingFile.current) void handleDocumentSelect(waitingFile.current);
    else document.querySelector<HTMLElement>(text.trim() ? ".analyzer-submit" : "#analysis-text")?.focus();
  };

  const handleHistoryRestore = useCallback((item: HistoryItem) => {
    if (isBusy) return;
    const restoredResult: AnalysisResponse =
      // Compact history deliberately stores no calculation result. Recompute
      // from the complete text rather than trusting a stored label or score.
      item.meta.engine === "calculation"
        ? getCalculationAnalysis(item.text, locale) ?? {
            label: "UNSURE",
            confidence: 0,
            meta: {
              engine: "unavailable",
              engineVersion: "arithmetic-history-invalid",
              externalSourcesChecked: false,
            },
          }
        : item.meta.engine === "demo-heuristic"
        ? getMockAnalysis(item.text)
        : {
            label: item.meta.language ? item.label : "UNSURE",
            confidence: item.meta.language ? item.confidence : 0,
            meta: {
              engine: item.meta.language ? item.meta.engine : "unavailable",
              engineVersion: item.meta.version,
              externalSourcesChecked: false,
              ...(item.meta.language ? { language: item.meta.language } : {}),
            },
          };

    setText(item.text);
    setAnalyzedText(item.text);
    setResult(restoredResult);
    setAnalyzedAt(new Date(item.analyzedAt));
    setValidationMessage(null);
    setError(null);
    setStatus("success");
    setOutcomeId(id => id + 1);
  }, [isBusy, locale]);

  const restoredHistoryId = useRef<string | null>(null);
  useEffect(() => {
    if (!history.isHydrated) return;
    const restoreId = (id: unknown) => {
      if (isBusy || typeof id !== "string") return false;
      const item = history.items.find(entry => entry.id === id);
      if (!item) return false;
      handleHistoryRestore(item);
      requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("analysis-text")?.focus()));
      return true;
    };
    const restore = (event: Event) => { if (!restoreId((event as CustomEvent<unknown>).detail)) event.preventDefault(); };
    window.addEventListener("rufact-history-restore", restore);
    const url = new URL(window.location.href);
    const requested = url.searchParams.get("history");
    if (requested && restoredHistoryId.current !== requested && restoreId(requested)) {
      restoredHistoryId.current = requested;
      url.searchParams.delete("history");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
    return () => window.removeEventListener("rufact-history-restore", restore);
  }, [history.isHydrated, history.items, isBusy, handleHistoryRestore]);

  return (
    <section
      id="analyzer"
      aria-busy={isBusy}
      aria-label={copy.analyzer.region}
      className="tool-gutter"
    >
      <div className="analyzer-grid">
        <TextAnalyzer
          text={text}
          canClear={text.length > 0 || result !== null || status === "error"}
          isLoading={status === "loading"}
          isExtracting={isExtracting}
          validationMessage={validationMessage}
          documentMessage={documentMessage}
          topic={topic}
          onTopicChange={value => setTopicOverride({ base: preferences.topic, value })}
          onTextChange={handleTextChange}
          onDocumentSelect={handleDocumentSelect}
          onClear={handleClear}
          onSubmit={handleSubmit}
          onAgreed={handleAgreed}
        />

        <div className="source-note">
          <ShieldCheck size={16} aria-hidden="true" />
          <p id="analyzer-source-notice" data-testid="analyzer-source-notice">
            {geminiConfigured ? (
              <>
                {copy.analyzer.sourcePrivacy} {copy.analyzer.privacyShort}{" "}
                <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer"
                  className="focus-ring rounded-sm font-semibold underline underline-offset-2">{copy.analyzer.terms}</a>
              </>
            ) : copy.analyzer.internetUnavailable}
            {cloudHistory !== "off" ? <> {accountCopy[locale][cloudHistory === "full" ? "fullNote" : "checkNote"]}</> : null}
          </p>
        </div>

        <div className="analyzer-result-slot min-w-0">
          <AnalysisResult
            draft={text}
            result={result}
            analyzedText={analyzedText ?? ""}
            status={status}
            timestamp={timestamp}
            error={error}
            onRetry={handleSubmit}
            onCancel={handleCancel}
            onNewCheck={handleClear}
            sourcesRequested={sourcesRequested}
            outcomeId={outcomeId}
          />
          {/* Always mounted, so the start of a check is announced; the outcome
              itself is announced by moving focus to it. */}
          <p className="sr-only" role="status">{status === "loading" ? resultStateCopy[locale].started : ""}</p>
        </div>
      </div>
    </section>
  );
}
