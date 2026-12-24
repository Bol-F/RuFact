// What a check found, before it is shown: the sources, and the judge's answer about the claims.
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { deriveClaimLabel } from "./claim-evidence.ts";
import type { GeminiClaim, GeminiReviewComplete, GeminiReviewUnavailable, GeminiSource } from "./source-review.ts";

export interface TavilyEvidenceSource extends GeminiSource {
  content: string;
}

export interface TavilyEvidence {
  query: string;
  /** Every query behind these sources, when there was more than one. */
  queries?: string[];
  sources: TavilyEvidenceSource[];
}

export type GeminiAssessmentComplete = Omit<
  GeminiReviewComplete,
  "agreesWithPrimary"
>;

export type GeminiAssessment =
  | GeminiAssessmentComplete
  | GeminiReviewUnavailable;

/** The explanation of a claim whose passages are about another event. */
export const OTHER_EVENT: Record<AppLocale, string> = {
  uz: "Topilgan parchalar aynan shu da’vo haqida ekani aniq emas: ular o‘xshash, lekin boshqa voqea haqida bo‘lishi mumkin. Shuning uchun da’vo yolg‘on deb belgilanmadi va tasdiqlanmadi ham.",
  ru: "Не ясно, что найденные фрагменты говорят именно об этом утверждении: они могут быть о похожем, но другом событии. Поэтому утверждение не названо ложным, но и не подтверждено.",
  en: "It is not clear that the passages found are about this very claim: they may describe a similar but different event. So the claim is not called false, and it is not confirmed either.",
};

/** Turns the named "false" claims into "not confirmed". The passages stay, so the person can read them. */
export function withdrawContradictions(assessment: GeminiAssessmentComplete, ids: readonly string[], locale: AppLocale): GeminiAssessmentComplete {
  const coverage = assessment.coverage ?? "partial";
  const withdrawn = (claim: GeminiClaim) => claim.assessment === "CONTRADICTED" && ids.includes(claim.id);
  if (!assessment.claims.some(withdrawn)) return assessment;
  const claims = assessment.claims.map(claim => withdrawn(claim)
    ? { ...claim, assessment: "UNVERIFIED" as const, explanation: OTHER_EVENT[locale], correction: null, needsExternalVerification: true } : claim);
  return {
    ...assessment, claims, label: deriveClaimLabel(claims, coverage), certainty: "low", warningSigns: [],
    explanation: summarizeValidatedClaims(claims, coverage, locale),
  };
}

/** Replace a conflicting provider headline with a conclusion from validated claims. */
export function summarizeValidatedClaims(
  claims: readonly GeminiClaim[], coverage: "complete" | "partial", locale: AppLocale,
): string {
  const label = deriveClaimLabel(claims, coverage);
  const copy = {
    en: { FAKE: "Retrieved sources contradict at least one factual claim.", REAL: "Retrieved sources support the checked factual claims.", UNSURE: "The checked claims have insufficient, mixed or incomplete evidence." },
    ru: { FAKE: "Найденные источники опровергают как минимум одно фактическое утверждение.", REAL: "Найденные источники подтверждают проверенные фактические утверждения.", UNSURE: "Для проверенных утверждений доказательства недостаточны, неоднозначны или неполны." },
    uz: { FAKE: "Topilgan manbalar kamida bitta faktik da’voni rad etadi.", REAL: "Topilgan manbalar tekshirilgan faktik da’volarni tasdiqlaydi.", UNSURE: "Tekshirilgan da’volar uchun dalillar yetarli emas, turlicha yoki to‘liq emas." },
  };
  const focused = claims.find(claim => claim.assessment === "CONTRADICTED")
    ?? claims.find(claim => claim.assessment === "MIXED" || claim.assessment === "UNVERIFIED")
    ?? claims[0];
  return `${copy[locale][label]} ${focused?.explanation ?? ""}`.trim();
}
