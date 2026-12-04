import type {
  GeminiClaim,
  GeminiClaimAssessment,
  GeminiClaimKind,
  GeminiReview,
  GeminiReviewCertainty,
  GeminiReviewLabel,
  GeminiReviewRequestOptions,
  GeminiSource,
  GeminiUnavailableReason,
} from "@/lib/gemini-review";
import type { TextLanguage } from "./text-language";
import { deriveClaimLabel, MAX_CORRECTION_LENGTH, readClaimEvidence, safeSourceHref } from "./claim-evidence.ts";
import { claimsCoverShortText, isSingleShortStatement, restoreClaimQuote } from "./claim-text.ts";
import { arithmeticExplanation, evaluateArithmeticClaim, type ArithmeticClaimResult } from "./arithmetic.ts";
import type { AppLocale } from "./i18n";
import { isSearchTopic } from "./search-topics.ts";

export type { GeminiReview } from "@/lib/gemini-review";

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

type DetectorSpec = {
  id: string;
  pattern: RegExp;
  title: string;
  description: string;
  tone: SignalTone;
  severity: SignalSeverity;
};

const MAX_TEXT_LENGTH = 5_000;
const REQUEST_TIMEOUT_MS = 32_000;
const DEMO_ENGINE_VERSION = "demo-heuristic-v1";

const riskDetectors: readonly DetectorSpec[] = [
  {
    id: "unnamed-experts",
    pattern: /уч[её]ные(?:\s+из\s+[^,.!?]+)?\s+(?:подтвердили|доказали|установили)/iu,
    title: "Неопределённая ссылка на экспертов",
    description:
      "Упоминаются учёные, но нет названия организации, публикации или ссылки на исследование.",
    tone: "risk",
    severity: "high",
  },
  {
    id: "absolute-benefit",
    pattern: /полностью\s+(?:очищает|защищает|излечивает)(?:\s+[^,.!?]{0,55})?/iu,
    title: "Категоричное обещание результата",
    description:
      "Абсолютные формулировки требуют особенно надёжных и проверяемых доказательств.",
    tone: "risk",
    severity: "high",
  },
  {
    id: "effortless-result",
    pattern: /без\s+(?:диет|лекарств|физических нагрузок)(?:\s+и\s+(?:диет|лекарств|физических нагрузок))?/iu,
    title: "Обещание результата без усилий",
    description:
      "Упрощённая причинно-следственная связь может быть признаком манипулятивного текста.",
    tone: "risk",
    severity: "medium",
  },
  {
    id: "urgency",
    pattern: /срочно(?:\s+перешлите)?/iu,
    title: "Давление через срочность",
    description:
      "Текст подталкивает действовать немедленно и оставляет меньше времени на проверку.",
    tone: "risk",
    severity: "medium",
  },
  {
    id: "forward-request",
    pattern: /перешлите\s+(?:всем|друзьям|родным)/iu,
    title: "Призыв к массовому распространению",
    description:
      "Просьба переслать сообщение до проверки характерна для вирусных недостоверных сообщений.",
    tone: "risk",
    severity: "medium",
  },
  {
    id: "fear-consequence",
    pattern: /(?:карты|сч[её]та)\s+[^.!?]{0,70}заблокируют(?:\s+навсегда)?/iu,
    title: "Запугивающее последствие",
    description:
      "Угроза блокировки используется как эмоциональный аргумент вместо проверяемого источника.",
    tone: "risk",
    severity: "high",
  },
  {
    id: "hidden-truth",
    pattern: /(?:официально\s+об\s+этом\s+пока\s+не\s+объявляют|врачи\s+скрывают)/iu,
    title: "Непроверяемая ссылка на скрытую информацию",
    description:
      "Утверждение заранее объясняет отсутствие подтверждений и затрудняет проверку.",
    tone: "risk",
    severity: "high",
  },
] as const;

const reassuringDetectors: readonly DetectorSpec[] = [
  {
    id: "named-official-source",
    pattern: /(?:росстат|мчс|минздрав|интерфакс|тасс|рбк|государственн(?:ой|ая)\s+дум(?:ы|а))/iu,
    title: "Назван проверяемый источник",
    description:
      "Организация указана явно, поэтому исходное сообщение можно найти и сопоставить.",
    tone: "reassuring",
    severity: "medium",
  },
  {
    id: "attribution",
    pattern: /(?:по\s+данным|пресс-служба|в\s+официальном\s+отч[её]те|на\s+официальном\s+сайте)/iu,
    title: "Есть атрибуция сообщения",
    description:
      "Текст указывает, кому принадлежит информация и где искать первоисточник.",
    tone: "reassuring",
    severity: "medium",
  },
  {
    id: "verifiable-detail",
    pattern: /(?:\d{1,2}[,.]\d+\s*%|\d{1,2}\s+[а-яё]+|номер\s+документа|результаты\s+голосования)/iu,
    title: "Указаны проверяемые детали",
    description:
      "Даты, числа или реквизиты помогают сопоставить утверждение с первичным источником.",
    tone: "reassuring",
    severity: "low",
  },
  {
    id: "qualified-language",
    pattern: /(?:ещ[её]\s+не\s+принято|по\s+сравнению|уточнил[аио]?|прош[её]л\s+первое\s+чтение)/iu,
    title: "Формулировки учитывают контекст",
    description:
      "В тексте есть оговорки, этапы процесса или границы применимости утверждения.",
    tone: "reassuring",
    severity: "low",
  },
] as const;

function collectDetections(text: string, specs: readonly DetectorSpec[]) {
  const signals: AnalysisSignal[] = [];
  const evidence: EvidenceSpan[] = [];

  for (const spec of specs) {
    const match = spec.pattern.exec(text);

    if (!match || typeof match.index !== "number") {
      continue;
    }

    const evidenceId = `${spec.id}-evidence`;
    const quote = match[0];

    signals.push({
      id: spec.id,
      title: spec.title,
      description: spec.description,
      tone: spec.tone,
      severity: spec.severity,
      evidenceIds: [evidenceId],
    });
    evidence.push({
      id: evidenceId,
      start: match.index,
      end: match.index + quote.length,
      quote,
      signalId: spec.id,
      tone: spec.tone,
    });
  }

  return { signals, evidence };
}

function createMeta(engine: AnalysisEngine, engineVersion: string): AnalysisMeta {
  return {
    engine,
    engineVersion,
    externalSourcesChecked: false,
  };
}

function isSignalTone(value: unknown): value is SignalTone {
  return value === "risk" || value === "reassuring";
}

function isSignalSeverity(value: unknown): value is SignalSeverity {
  return value === "low" || value === "medium" || value === "high";
}

function isGeminiLabel(value: unknown): value is GeminiReviewLabel {
  return value === "REAL" || value === "FAKE" || value === "UNSURE";
}

function isGeminiCertainty(value: unknown): value is GeminiReviewCertainty {
  return value === "low" || value === "medium" || value === "high";
}

function isGeminiClaimKind(value: unknown): value is GeminiClaimKind {
  return value === "FACTUAL" || value === "OPINION";
}

function isGeminiClaimAssessment(
  value: unknown,
): value is GeminiClaimAssessment {
  return (
    value === "SUPPORTED" ||
    value === "CONTRADICTED" ||
    value === "MIXED" ||
    value === "UNVERIFIED" ||
    value === "NOT_APPLICABLE"
  );
}

function isGeminiUnavailableReason(
  value: unknown,
): value is GeminiUnavailableReason {
  return (
    value === "not-configured" ||
    value === "search-not-configured" ||
    value === "search-rate-limited" ||
    value === "no-search-results" ||
    value === "search-error" ||
    value === "primary-unavailable" ||
    value === "timeout" ||
    value === "rate-limited" ||
    value === "blocked" ||
    value === "invalid-response" ||
    value === "upstream-error"
  );
}

function sanitizeGeminiReview(
  value: unknown,
  primaryLabel: AnalysisLabel,
  analyzedText: string,
): GeminiReview | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const review = value as Record<string, unknown>;
  if (review.provider !== "gemini") {
    return null;
  }

  if (review.status === "unavailable") {
    const keys = Object.keys(review);
    return keys.length === 3 &&
      keys.every((key) => ["status", "provider", "reason"].includes(key)) &&
      isGeminiUnavailableReason(review.reason)
      ? {
          status: "unavailable",
          provider: "gemini",
          reason: review.reason,
        }
      : null;
  }

  const completeKeys = Object.keys(review);
  const modern = review.promptVersion === "misinfo-tavily-v4";
  const expectedCompleteKeys = [
    "status",
    "provider",
    "model",
    "promptVersion",
    "label",
    "certainty",
    "agreesWithPrimary",
    "explanation",
    "warningSigns",
    "claims",
    "externalSourcesChecked",
    "searchQueries",
    "sources",
    ...(modern ? ["coverage"] : []),
  ];

  if (
    completeKeys.length !== expectedCompleteKeys.length ||
    !completeKeys.every((key) => expectedCompleteKeys.includes(key)) ||
    review.status !== "complete" ||
    typeof review.model !== "string" ||
    review.model.length === 0 ||
    review.model.length > 100 ||
    (!modern && review.promptVersion !== "misinfo-tavily-v3") ||
    (modern && review.coverage !== "complete" && review.coverage !== "partial") ||
    !isGeminiLabel(review.label) ||
    !isGeminiCertainty(review.certainty) ||
    typeof review.explanation !== "string" ||
    review.explanation.length < 10 ||
    review.explanation.length > 1_200 ||
    !Array.isArray(review.warningSigns) ||
    review.warningSigns.length > 5 ||
    !Array.isArray(review.claims) ||
    review.claims.length < 1 ||
    review.claims.length > 6 ||
    review.externalSourcesChecked !== true ||
    !Array.isArray(review.searchQueries) ||
    review.searchQueries.length < 1 ||
    review.searchQueries.length > 8 ||
    !Array.isArray(review.sources) ||
    review.sources.length < 1 ||
    review.sources.length > 8
  ) {
    return null;
  }

  const explanation = review.explanation.trim();
  if (explanation.length < 10 || explanation.length > 1_200) {
    return null;
  }

  const expectedAgreement =
    review.label === "UNSURE" || primaryLabel === "UNSURE" ? null : review.label === primaryLabel;
  if (review.agreesWithPrimary !== expectedAgreement) {
    return null;
  }

  const warningSigns: string[] = [];
  for (const item of review.warningSigns) {
    if (typeof item !== "string") {
      return null;
    }
    const normalized = item.trim();
    if (!normalized || normalized.length > 220) {
      return null;
    }
    warningSigns.push(normalized);
  }

  const claims: GeminiClaim[] = [];
  for (const [index, claimValue] of review.claims.entries()) {
    if (!claimValue || typeof claimValue !== "object") {
      return null;
    }

    const claim = claimValue as Record<string, unknown>;
    const claimKeys = Object.keys(claim);
    if (
      claimKeys.length !== (modern ? 8 : 6) ||
      !claimKeys.every((key) =>
        [
          "id",
          "quote",
          "kind",
          "assessment",
          "explanation",
          "needsExternalVerification",
          ...(modern ? ["evidence", "correction"] : []),
        ].includes(key),
      ) ||
      claim.id !== `claim-${index + 1}` ||
      typeof claim.quote !== "string" ||
      !isGeminiClaimKind(claim.kind) ||
      !isGeminiClaimAssessment(claim.assessment) ||
      typeof claim.explanation !== "string" ||
      typeof claim.needsExternalVerification !== "boolean"
    ) {
      return null;
    }

    const quote = restoreClaimQuote(claim.quote, analyzedText, modern && isSingleShortStatement(analyzedText));
    const claimExplanation = claim.explanation.trim();
    const validPair =
      claim.kind === "OPINION"
        ? claim.assessment === "NOT_APPLICABLE"
        : claim.assessment !== "NOT_APPLICABLE";
    const expectedVerification =
      claim.kind === "FACTUAL" &&
      (claim.assessment === "MIXED" || claim.assessment === "UNVERIFIED");

    if (
      quote === null || quote.length < 4 ||
      quote.length > 320 ||
      claimExplanation.length < 10 ||
      claimExplanation.length > 500 ||
      !validPair ||
      claim.needsExternalVerification !== expectedVerification
    ) {
      return null;
    }

    claims.push({
      id: claim.id,
      quote,
      kind: claim.kind,
      assessment: claim.assessment,
      explanation: claimExplanation,
      needsExternalVerification: expectedVerification,
    });
  }

  const searchQueries: string[] = [];
  for (const query of review.searchQueries) {
    if (typeof query !== "string") return null;
    const normalized = query.trim();
    if (!normalized || normalized.length > 700 || searchQueries.includes(normalized)) {
      return null;
    }
    searchQueries.push(normalized);
  }

  const sources: GeminiSource[] = [];
  const sourceUrls = new Set<string>();
  for (const [index, sourceValue] of review.sources.entries()) {
    if (!sourceValue || typeof sourceValue !== "object") return null;
    const source = sourceValue as Record<string, unknown>;
    const sourceKeys = Object.keys(source);
    if (
      sourceKeys.length !== 3 ||
      !sourceKeys.every((key) => ["id", "title", "url"].includes(key)) ||
      source.id !== `source-${index + 1}` ||
      typeof source.title !== "string" ||
      typeof source.url !== "string"
    ) {
      return null;
    }
    const title = source.title.trim();
    const url = source.url.trim();
    if (!title || title.length > 240 || url.length > 2_048 || sourceUrls.has(url)) {
      return null;
    }
    if (!safeSourceHref({ id: source.id, title, url })) return null;
    sourceUrls.add(url);
    sources.push({ id: source.id, title, url });
  }

  if (modern) {
    for (const [index, claimValue] of review.claims.entries()) {
      const raw = claimValue as Record<string, unknown>;
      const claim = claims[index];
      const passages = readClaimEvidence(raw.evidence, sources);
      if (!passages || ((claim.assessment === "SUPPORTED" || claim.assessment === "CONTRADICTED") && !passages.length) ||
        (claim.kind === "OPINION" && passages.length)) return null;
      claim.evidence = passages;
      claim.correction = null;
      if (raw.correction !== null) {
        if (!raw.correction || typeof raw.correction !== "object" || Array.isArray(raw.correction)) return null;
        const correction = raw.correction as Record<string, unknown>;
        if (Object.keys(correction).length !== 2 || !Object.keys(correction).every(key => key === "text" || key === "evidence") ||
          claim.kind !== "FACTUAL" || claim.assessment !== "CONTRADICTED" || typeof correction.text !== "string") return null;
        const text = correction.text.trim();
        const passages = readClaimEvidence(correction.evidence, sources);
        if (text.length < 4 || text.length > MAX_CORRECTION_LENGTH || text === claim.quote || !passages?.length) return null;
        claim.correction = { text, evidence: passages };
      }
    }
    const original = analyzedText.trim();
    if (isSingleShortStatement(original) &&
      (claims.length !== 1 || claims[0].quote !== original)) return null;
    if (review.coverage === "complete" && !claimsCoverShortText(claims.map(claim => claim.quote), original)) return null;
    if (deriveClaimLabel(claims, review.coverage as "complete" | "partial") !== review.label) return null;
  }

  return {
    status: "complete",
    provider: "gemini",
    model: review.model,
    promptVersion: modern ? "misinfo-tavily-v4" : "misinfo-tavily-v3",
    label: review.label,
    certainty: review.certainty,
    agreesWithPrimary: expectedAgreement,
    explanation,
    warningSigns,
    claims,
    externalSourcesChecked: true,
    searchQueries,
    sources,
    ...(modern ? { coverage: review.coverage as "complete" | "partial" } : {}),
  };
}

function sanitizeAnalysisResponse(
  value: unknown,
  analyzedText: string,
  defaultMeta: AnalysisMeta,
  locale: AppLocale,
): AnalysisResponse | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const candidate = value as Record<string, unknown>;

  if (
    (candidate.label !== "REAL" && candidate.label !== "FAKE" && candidate.label !== "UNSURE") ||
    typeof candidate.confidence !== "number" ||
    !Number.isFinite(candidate.confidence) ||
    candidate.confidence < 0 ||
    candidate.confidence > 1
  ) {
    return null;
  }

  if (candidate.meta && typeof candidate.meta === "object" &&
    (candidate.meta as Record<string, unknown>).engine === "calculation") {
    const meta = candidate.meta as Record<string, unknown>;
    const computed = getCalculationAnalysis(analyzedText, locale);
    if (!computed?.calculation || !candidate.calculation || typeof candidate.calculation !== "object" ||
      Array.isArray(candidate.calculation) || candidate.label !== computed.label || candidate.confidence !== 0 ||
      meta.engineVersion !== ARITHMETIC_ENGINE_VERSION || meta.externalSourcesChecked !== false ||
      candidate.geminiReview !== undefined) return null;
    const raw = candidate.calculation as Record<string, unknown>;
    const expected = computed.calculation;
    const keys = Object.keys(expected) as (keyof ArithmeticClaimResult)[];
    if (Object.keys(raw).length !== keys.length || keys.some(key => raw[key] !== expected[key])) return null;
    // Recompute from the submitted text rather than accepting provider/stored correctness.
    return computed;
  }
  if (candidate.calculation !== undefined) return null;

  if (candidate.label === "UNSURE" && (
    candidate.confidence !== 0 || !candidate.meta || typeof candidate.meta !== "object" ||
    (candidate.meta as Record<string, unknown>).engine !== "unavailable"
  )) return null;

  const response: AnalysisResponse = {
    label: candidate.label,
    confidence: candidate.confidence,
    meta: defaultMeta,
  };

  if (typeof candidate.explanation === "string" && candidate.explanation.length <= 2_000) {
    response.explanation = candidate.explanation;
  }

  if (Array.isArray(candidate.signals)) {
    response.signals = candidate.signals
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
      .filter(
        (entry) =>
          typeof entry.id === "string" &&
          typeof entry.title === "string" &&
          typeof entry.description === "string" &&
          isSignalTone(entry.tone) &&
          isSignalSeverity(entry.severity) &&
          Array.isArray(entry.evidenceIds),
      )
      .slice(0, 12)
      .map((entry) => ({
        id: entry.id as string,
        title: (entry.title as string).slice(0, 160),
        description: (entry.description as string).slice(0, 600),
        tone: entry.tone as SignalTone,
        severity: entry.severity as SignalSeverity,
        evidenceIds: (entry.evidenceIds as unknown[])
          .filter((id): id is string => typeof id === "string")
          .slice(0, 6),
      }));
  }

  if (Array.isArray(candidate.evidence)) {
    response.evidence = candidate.evidence
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
      .filter((entry) => {
        if (
          typeof entry.id !== "string" ||
          typeof entry.start !== "number" ||
          typeof entry.end !== "number" ||
          typeof entry.quote !== "string" ||
          typeof entry.signalId !== "string" ||
          !isSignalTone(entry.tone)
        ) {
          return false;
        }

        const start = Math.trunc(entry.start);
        const end = Math.trunc(entry.end);
        return (
          start >= 0 &&
          end > start &&
          end <= analyzedText.length &&
          analyzedText.slice(start, end) === entry.quote
        );
      })
      .slice(0, 16)
      .map((entry) => ({
        id: entry.id as string,
        start: Math.trunc(entry.start as number),
        end: Math.trunc(entry.end as number),
        quote: entry.quote as string,
        signalId: entry.signalId as string,
        tone: entry.tone as SignalTone,
      }));
  }

  if (candidate.meta && typeof candidate.meta === "object") {
    const meta = candidate.meta as Record<string, unknown>;
    if (
      (meta.engine === "demo-heuristic" || meta.engine === "external-model" || meta.engine === "unavailable") &&
      typeof meta.engineVersion === "string" &&
      typeof meta.externalSourcesChecked === "boolean"
    ) {
      response.meta = {
        engine: meta.engine,
        engineVersion: meta.engineVersion.slice(0, 100),
        externalSourcesChecked: false,
        ...(meta.language === "ru" || meta.language === "en" ? { language: meta.language } : {}),
        ...(meta.inputLanguage === "uz" || meta.inputLanguage === "ru" || meta.inputLanguage === "en" || meta.inputLanguage === "unknown" ? { inputLanguage: meta.inputLanguage } : {}),
      };
    }
  }

  if (candidate.geminiReview) {
    const geminiReview = sanitizeGeminiReview(
      candidate.geminiReview,
      response.label,
      analyzedText,
    );
    if (geminiReview) {
      response.geminiReview = geminiReview;
      if (geminiReview.status === "complete") {
        const currentMeta = response.meta ?? defaultMeta;
        response.meta = {
          ...currentMeta,
          externalSourcesChecked: true,
        };
      }
    } else {
      // A review the client cannot validate is reported, never silently dropped:
      // otherwise the result would quietly fall back to a statistical label.
      response.geminiReview = { status: "unavailable", provider: "gemini", reason: "invalid-response" };
    }
  }

  return response;
}

/**
 * Deterministic local classifier used by the Next.js mock route and as an
 * offline fallback for that route only. It is a UI demo, not a factuality verdict.
 */
export function getMockAnalysis(text: string): AnalysisResponse {
  const normalizedText = text.trim();
  const risk = collectDetections(normalizedText, riskDetectors);
  const reassuring = collectDetections(normalizedText, reassuringDetectors);
  const riskScore = risk.signals.length;
  const reassuringScore = reassuring.signals.length;
  const isDefaultMedicalExample = normalizedText
    .toLocaleLowerCase("ru-RU")
    .includes("горячей воды натощак");
  const isFake = isDefaultMedicalExample || riskScore - Math.min(reassuringScore, 2) >= 2;

  const selected = isFake ? risk : reassuring;
  const confidence = isDefaultMedicalExample
    ? 0.91
    : isFake
      ? Math.min(0.95, Number((0.8 + riskScore * 0.03).toFixed(2)))
      : Math.min(
          0.92,
          Number((0.75 + reassuringScore * 0.04 + Number(riskScore === 0) * 0.03).toFixed(2)),
        );

  if (isFake && reassuringScore === 0) {
    selected.signals.push({
      id: "missing-verifiable-source",
      title: "Нет конкретного проверяемого источника",
      description:
        "В тексте не найдено названия публикации, официального документа или другого первоисточника.",
      tone: "risk",
      severity: "high",
      evidenceIds: [],
    });
  }

  return {
    label: isFake ? "FAKE" : "REAL",
    confidence,
    explanation: isFake
      ? "В тексте обнаружены языковые признаки, которые часто встречаются в недостоверных или манипулятивных сообщениях. Это повод проверить утверждения по первоисточникам, а не окончательный вердикт."
      : "Выраженные языковые признаки манипуляции не обнаружены. Формулировки выглядят проверяемыми, но содержание фактов всё равно нужно сопоставить с первоисточником.",
    signals: selected.signals,
    evidence: selected.evidence,
    meta: createMeta("demo-heuristic", DEMO_ENGINE_VERSION),
  };
}

export type AnalysisErrorKind =
  | "cancelled"
  | "timeout"
  | "network"
  | "rate-limited"
  | "rejected"
  | "unavailable";

/** A failed check, classified so the interface can say what happened and what to do. */
export class AnalysisRequestError extends Error {
  readonly kind: AnalysisErrorKind;
  readonly status: number | null;
  /** Seconds until a retry is allowed, from a 429 Retry-After header. */
  readonly retryAfterSeconds: number | null;

  constructor(kind: AnalysisErrorKind, message: string, status: number | null = null, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = "AnalysisRequestError";
    this.kind = kind;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const MAX_RETRY_AFTER_SECONDS = 86_400;

/** Reads delta-seconds or an HTTP date; anything else is ignored. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/u.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isSafeInteger(seconds) && seconds <= MAX_RETRY_AFTER_SECONDS ? seconds : null;
  }
  const date = Date.parse(trimmed);
  if (!Number.isFinite(date)) return null;
  const seconds = Math.ceil((date - now) / 1000);
  return seconds >= 0 && seconds <= MAX_RETRY_AFTER_SECONDS ? seconds : null;
}

function errorFromStatus(response: Response) {
  const message = `Analysis request failed with status ${response.status}.`;
  if (response.status === 429) {
    return new AnalysisRequestError("rate-limited", message, 429, parseRetryAfter(response.headers.get("Retry-After")));
  }
  if ([400, 403, 413, 415].includes(response.status)) {
    return new AnalysisRequestError("rejected", message, response.status);
  }
  // The hosting platform ends a function that runs past its limit with 504
  // before the client timer fires, so a gateway timeout is a slow check too.
  if (response.status === 504 || response.status === 408) {
    return new AnalysisRequestError("timeout", message, response.status);
  }
  return new AnalysisRequestError("unavailable", message, response.status);
}

export interface AnalyzeTextOptions extends GeminiReviewRequestOptions {
  /** Lets the person stop waiting; the request is aborted, not left running in the tab. */
  signal?: AbortSignal;
}

/**
 * Sends text through the same-origin Next.js route. That route reads the server-only
 * ML_API_URL setting and proxies FastAPI without exposing backend topology to browsers.
 * Source review is independent of ML. Without either result, the route returns
 * an explicit UNSURE/no-model response rather than a synthetic classifier verdict.
 */
export async function analyzeText(
  text: string,
  options: AnalyzeTextOptions = {},
): Promise<AnalysisResponse> {
  if (typeof text !== "string" || text.trim().length === 0) {
    throw new Error("Введите текст для проверки.");
  }

  const normalizedText = text.trim();

  if (normalizedText.length > MAX_TEXT_LENGTH) {
    throw new Error("Текст не должен превышать 5000 символов.");
  }

  if (options.topic !== undefined && !isSearchTopic(options.topic)) {
    throw new Error("Invalid search topic.");
  }

  const external = options.signal;
  if (external?.aborted) {
    throw new AnalysisRequestError("cancelled", "Analysis request was cancelled.");
  }
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  const cancel = () => controller.abort();
  external?.addEventListener("abort", cancel, { once: true });
  const abortedError = () => timedOut
    ? new AnalysisRequestError("timeout", "Analysis request timed out.")
    : new AnalysisRequestError("cancelled", "Analysis request was cancelled.");

  try {
    let response: Response;
    try {
      response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: normalizedText,
          useGemini: options.useGemini === true,
          locale: options.locale ?? "uz",
          ...(options.topic && options.topic !== "general" ? { topic: options.topic } : {}),
        }),
        cache: "no-store",
        signal: controller.signal,
      });
    } catch {
      throw controller.signal.aborted
        ? abortedError()
        : new AnalysisRequestError("network", "Analysis request could not reach the server.");
    }

    if (!response.ok) {
      throw errorFromStatus(response);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (controller.signal.aborted) throw abortedError();
      throw new AnalysisRequestError("unavailable", "Analysis response has an invalid shape.", response.status);
    }
    const parsed = sanitizeAnalysisResponse(
      payload,
      normalizedText,
      createMeta("demo-heuristic", DEMO_ENGINE_VERSION),
      options.locale ?? "uz",
    );

    if (!parsed) {
      throw new AnalysisRequestError("unavailable", "Analysis response has an invalid shape.", response.status);
    }

    return parsed;
  } finally {
    clearTimeout(timeoutId);
    external?.removeEventListener("abort", cancel);
  }
}
