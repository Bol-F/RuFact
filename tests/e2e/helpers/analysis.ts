import type { AnalysisResponse } from "#src/modules/verification/client/analyze-text.ts";

// Deterministic UI results: no Gemini, Tavily or deployed ML service is called.
export function analysisFixture(label: AnalysisResponse["label"] = "REAL", confidence = 0.83): AnalysisResponse {
  return {
    label,
    confidence,
    explanation: "A submitted result for deterministic analyzer UI regression coverage.",
    meta: {
      engine: "external-model",
      engineVersion: "analyzer-ui-regression-v1",
      externalSourcesChecked: false,
      language: "ru",
    },
  };
}

/** Headline for a statistical-only result: it never claims a fact check happened. */
export const notCheckedHeadline = {
  uz: "Manbalar bo‘yicha tekshirilmadi",
  ru: "Проверка по источникам не выполнена",
  en: "Not checked against sources",
} as const;

/** Neutral headline colour used for every result without a source conclusion. */
// The "unverified" token in the light theme (#545d6e).
export const NEUTRAL_HEADLINE_COLOR = "rgb(84, 93, 110)";
