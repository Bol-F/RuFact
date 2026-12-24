// Reads the server's answer. A source result that is not exactly in the agreed format is refused, never repaired.
// For the style rating, signals that do not fit are left out.
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { ArithmeticClaimResult } from "../domain/arithmetic.ts";
import { ARITHMETIC_ENGINE_VERSION, getCalculationAnalysis, type AnalysisLabel, type AnalysisMeta, type AnalysisResponse, type SignalSeverity, type SignalTone } from "../domain/analysis.ts";
import { deriveClaimLabel, MAX_CORRECTION_LENGTH, readClaimEvidence, safeSourceHref } from "../domain/claim-evidence.ts";
import { claimsCoverShortText, isSingleShortStatement, restoreClaimQuote } from "../domain/claim-text.ts";
import type { GeminiClaim, GeminiClaimAssessment, GeminiClaimKind, GeminiReview, GeminiReviewCertainty, GeminiReviewLabel, GeminiSource, GeminiUnavailableReason } from "../domain/source-review.ts";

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

export function sanitizeAnalysisResponse(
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
