// The answer of `/api/analyze`, and the one verdict that is shown for it.
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { TextLanguage } from "#src/modules/language/domain/detection/text-language.ts";
import { arithmeticExplanation, evaluateArithmeticClaim, type ArithmeticClaimResult } from "./arithmetic.ts";
import { deriveClaimLabel } from "./claim-evidence.ts";
import type { GeminiReview } from "./source-review.ts";

export type AnalysisLabel = "REAL" | "FAKE" | "UNSURE";
export type SignalTone = "risk" | "reassuring";
export type SignalSeverity = "low" | "medium" | "high";
export type AnalysisEngine = "demo-heuristic" | "external-model" | "unavailable" | "calculation";
export const ARITHMETIC_ENGINE_VERSION = "arithmetic-v1";

export interface EvidenceSpan {
  id: string;
  start: number;
  end: number;
  quote: string;
  signalId: string;
  tone: SignalTone;
}

export interface AnalysisSignal {
  id: string;
  title: string;
  description: string;
  tone: SignalTone;
  severity: SignalSeverity;
  evidenceIds: string[];
}

export interface AnalysisMeta {
  engine: AnalysisEngine;
  engineVersion: string;
  externalSourcesChecked: boolean;
  language?: "ru" | "en";
  inputLanguage?: TextLanguage;
}

export interface AnalysisResponse {
  label: AnalysisLabel;
  confidence: number;
  explanation?: string;
  signals?: AnalysisSignal[];
  evidence?: EvidenceSpan[];
  meta?: AnalysisMeta;
  geminiReview?: GeminiReview;
  calculation?: ArithmeticClaimResult;
}

/** Whole supported equations are facts we can check exactly, without a model. */
export function getCalculationAnalysis(text: string, locale: AppLocale): AnalysisResponse | null {
  const calculation = evaluateArithmeticClaim(text);
  if (!calculation) return null;
  return {
    label: calculation.correct ? "REAL" : "FAKE",
    confidence: 0, // Wire compatibility only; deterministic results never display a probability.
    explanation: arithmeticExplanation(calculation, locale),
    calculation,
    meta: { engine: "calculation", engineVersion: ARITHMETIC_ENGINE_VERSION,
      externalSourcesChecked: false, inputLanguage: "unknown" },
  };
}

/** Source evidence leads the public conclusion; a text classifier is a separate signal. */
export function getPublicVerdict(result: AnalysisResponse) {
  if (result.meta?.engine === "calculation") {
    const computed = evaluateArithmeticClaim(result.calculation?.expression ?? "");
    if (computed) return { basis: "calculation" as const, label: computed.correct ? "REAL" as const : "FAKE" as const,
      confidence: null, certainty: null, explanation: result.explanation };
    return { basis: "unavailable" as const, label: "UNSURE" as const,
      confidence: null, certainty: null, explanation: undefined };
  }
  if (result.geminiReview?.status === "complete") {
    return {
      basis: "sources" as const,
      label: result.geminiReview.promptVersion === "misinfo-tavily-v4"
        ? deriveClaimLabel(result.geminiReview.claims, result.geminiReview.coverage) : result.geminiReview.label,
      confidence: null,
      certainty: result.geminiReview.certainty,
      explanation: result.geminiReview.explanation,
    };
  }
  if (result.meta?.engine === "unavailable" || result.label === "UNSURE") {
    return { basis: "unavailable" as const, label: "UNSURE" as const,
      confidence: null, certainty: null, explanation: result.explanation };
  }
  return { basis: "statistical" as const, label: result.label,
    confidence: result.confidence, certainty: null, explanation: result.explanation };
}

/** Why a check failed, in the words the interface has a text for. */
export type AnalysisErrorKind =
  | "cancelled"
  | "timeout"
  | "network"
  | "rate-limited"
  | "rejected"
  | "unavailable";
