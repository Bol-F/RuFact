import type { GeminiClaimAssessment, GeminiClaimKind } from "../domain/source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";

export const claimCopy = {
  en: {
    claim: "Your claim",
    why: "Why",
    whyWrong: "Why it is wrong",
    correction: "Correct fact",
    evidence: "Evidence",
    correctionEvidence: "Evidence for the correction",
    source: "Source",
    claimsOmitted: "More claim details do not fit this message. Check the same text on the website for a full report.",
    partialCoverage: "Only some claims were checked. The remaining statements have not been verified.",
  },
  ru: {
    claim: "Ваше утверждение",
    why: "Почему",
    whyWrong: "Почему это неверно",
    correction: "Верный факт",
    evidence: "Доказательство",
    correctionEvidence: "Источник верного факта",
    source: "Источник",
    claimsOmitted: "Часть подробностей не помещается в сообщение. Проверьте тот же текст на сайте, чтобы получить полный отчёт.",
    partialCoverage: "Проверена только часть утверждений. Остальные утверждения не проверены.",
  },
  uz: {
    claim: "Sizning da’vongiz",
    why: "Nega",
    whyWrong: "Nega bu noto‘g‘ri",
    correction: "To‘g‘ri fakt",
    evidence: "Dalil",
    correctionEvidence: "To‘g‘ri fakt uchun dalil",
    source: "Manba",
    claimsOmitted: "Ayrim da’vo tafsilotlari bu xabarga sig‘maydi. To‘liq hisobot uchun ayni matnni saytda tekshiring.",
    partialCoverage: "Da’volarning faqat bir qismi tekshirildi. Qolgan da’volar tekshirilmagan.",
  },
} satisfies Record<AppLocale, Record<string, string>>;


export const claimAssessmentCopy: Record<AppLocale, Record<GeminiClaimAssessment, string>> = {
  en: { SUPPORTED: "Supported", CONTRADICTED: "Contradicted", MIXED: "Sources differ", UNVERIFIED: "Not enough evidence", NOT_APPLICABLE: "Subjective" },
  ru: { SUPPORTED: "Подтверждается", CONTRADICTED: "Опровергается", MIXED: "Источники расходятся", UNVERIFIED: "Недостаточно данных", NOT_APPLICABLE: "Субъективная оценка" },
  uz: { SUPPORTED: "Tasdiqlanadi", CONTRADICTED: "Rad etiladi", MIXED: "Manbalar farq qiladi", UNVERIFIED: "Dalillar yetarli emas", NOT_APPLICABLE: "Subyektiv fikr" },
};

export const claimKindCopy: Record<AppLocale, Record<GeminiClaimKind, string>> = {
  en: { FACTUAL: "Factual claim", OPINION: "Opinion" },
  ru: { FACTUAL: "Утверждение о факте", OPINION: "Мнение" },
  uz: { FACTUAL: "Faktga oid da’vo", OPINION: "Fikr" },
};
