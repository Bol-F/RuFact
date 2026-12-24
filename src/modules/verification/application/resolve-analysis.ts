import type { AnalysisResponse } from "../client/analyze-text.ts";
import { getCalculationAnalysis } from "../client/analyze-text.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { detectTextLanguage, type TextLanguage } from "#src/modules/language/domain/detection/text-language.ts";
import type { GeminiAssessment } from "../infrastructure/gemini-judge.ts";
import type { SearchTopic } from "#src/shared/search-topics.ts";

interface AnalysisRoutingInput {
  text: string;
  locale: AppLocale;
  useGemini?: boolean;
  mlConfigured: boolean;
  topic?: SearchTopic;
}

interface AnalysisRoutingDependencies {
  requestMl: (text: string) => Promise<{ ok: true; payload: AnalysisResponse } | { ok: false }>;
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
  // The wording model rates style, not facts. It is asked only when the caller wants no source check: beside one its
  // answer could be read as a verdict, and when that check failed it used to be the only label left.
  const canRunMl = !needsSources && input.mlConfigured && (inputLanguage === "ru" || inputLanguage === "en");
  const mlResult = canRunMl ? await dependencies.requestMl(input.text).catch(() => ({ ok: false as const })) : { ok: false as const };
  const assessment = needsSources ? await dependencies.getAssessment(input.text, input.locale, inputLanguage, input.topic ?? "general").catch(() => ({
    status: "unavailable" as const, provider: "gemini" as const, reason: "upstream-error" as const,
  })) : null;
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
      // Part of the public format from the time when a wording model answered beside the sources.
      agreesWithPrimary: null,
    },
  };
}
