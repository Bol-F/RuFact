import type { AnalysisResponse } from "../api.ts";
import { getCalculationAnalysis } from "../api.ts";
import type { AppLocale } from "../i18n";
import { detectTextLanguage, type TextLanguage } from "../text-language.ts";
import type { GeminiAssessment } from "./gemini-review-core";
import type { SearchTopic } from "../search-topics";

interface AnalysisRoutingInput {
  text: string;
  locale: AppLocale;
  useGemini?: boolean;
  mlConfigured: boolean;
  topic?: SearchTopic;
}

interface AnalysisRoutingDependencies {
  /** The signal stops a request whose answer is no longer needed. */
  requestMl: (text: string, signal: AbortSignal) => Promise<{ ok: true; payload: AnalysisResponse } | { ok: false }>;
  // Production supplies the rate-limited, server-authenticated wrapper, not raw provider fetches.
  getAssessment: (text: string, locale: AppLocale, inputLanguage: TextLanguage, topic?: SearchTopic) => Promise<GeminiAssessment>;
}

/** Orchestrate after HTTP validation/rate limiting. Uzbek never consumes ML capacity or needs its JWT. */
export async function resolveAnalysis(
  input: AnalysisRoutingInput,
  dependencies: AnalysisRoutingDependencies,
): Promise<AnalysisResponse> {
  // HTTP abuse/body/origin guards still run first; math needs no external quota or JWT.
  const calculation = getCalculationAnalysis(input.text, input.locale);
  if (calculation) return calculation;
  const inputLanguage = detectTextLanguage(input.text);
  const isUzbek = inputLanguage === "uz";
  // Uzbek has no statistical model. Its verification path is always Tavily → Gemini,
  // including requests from older clients which still send useGemini:false.
  const needsSources = isUzbek || input.useGemini === true;
  const canRunMl = input.mlConfigured && (inputLanguage === "ru" || inputLanguage === "en");
  const mlStop = new AbortController();
  const noMl = { ok: false as const };
  const mlRequest = canRunMl ? dependencies.requestMl(input.text, mlStop.signal).catch(() => noMl) : Promise.resolve(noMl);
  const assessment = needsSources ? await dependencies.getAssessment(input.text, input.locale, inputLanguage, input.topic ?? "general").catch(() => ({
    status: "unavailable" as const, provider: "gemini" as const, reason: "upstream-error" as const,
  })) : null;
  // A finished source check is the answer. The statistical model only adds to it, so its answer is used if it is
  // already here and is not waited for: a sleeping model server used to add up to 8 s. Without a finished source
  // check it is all there is, so it is waited for as before.
  const mlResult = assessment?.status === "complete"
    ? await Promise.race([mlRequest, new Promise<typeof noMl>(resolve => { setTimeout(() => resolve(noMl), 0); })])
    : await mlRequest;
  mlStop.abort();
  const result: AnalysisResponse = mlResult.ok ? {
    ...mlResult.payload,
    meta: mlResult.payload.meta ? { ...mlResult.payload.meta, inputLanguage }
      : undefined,
  } : {
    label: "UNSURE", confidence: 0, signals: [], evidence: [],
    meta: { engine: "unavailable", engineVersion: isUzbek ? "uzbek-source-only-v1" : "no-statistical-model",
      inputLanguage, externalSourcesChecked: false },
  };
  if (!assessment) return result;
  return {
    ...result,
    meta: result.meta ? { ...result.meta, externalSourcesChecked: assessment.status === "complete" }
      : undefined,
    geminiReview: assessment.status === "unavailable" ? assessment : {
      ...assessment,
      agreesWithPrimary: result.label === "UNSURE" || assessment.label === "UNSURE" ? null
        : result.label === assessment.label,
    },
  };
}
