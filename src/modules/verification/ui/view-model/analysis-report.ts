import type { AnalysisResponse } from "../../client/analyze-text.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { methodNoteOf, verdictCopy } from "../../copy/verdict-copy.ts";
import { describeVerdict, styleSignalQuotes } from "./verdict-presentation.ts";
import { claimAssessmentCopy, claimCopy, claimKindCopy } from "../../copy/claim-copy.ts";
import { resolveClaimEvidence, safeSourceHref } from "../../domain/claim-evidence.ts";
import { arithmeticCopy, arithmeticExplanation, evaluateArithmeticClaim } from "../../domain/arithmetic.ts";

interface AnalysisReportInput {
  result: AnalysisResponse;
  analyzedText: string;
  timestamp: string;
  locale?: AppLocale;
}

const localeTag = { en: "en-GB", ru: "ru-RU", uz: "uz-Latn-UZ" } as const satisfies Record<AppLocale, string>;

export function buildAnalysisReport({
  result,
  analyzedText,
  timestamp,
  locale = "ru",
}: AnalysisReportInput) {
  const calculation = result.meta?.engine === "calculation"
    ? evaluateArithmeticClaim(analyzedText) : null;
  if (result.meta?.engine === "calculation" && !calculation) {
    throw new Error("Cannot export an unsupported arithmetic claim.");
  }
  if (calculation) {
    const detail = arithmeticCopy[locale];
    const reportCopy = {
      en: { report: "RUFACT REPORT", date: "Analysis date", result: "Result" },
      ru: { report: "ОТЧЁТ RUFACT", date: "Дата анализа", result: "Результат" },
      uz: { report: "RUFACT HISOBOTI", date: "Tahlil sanasi", result: "Natija" },
    }[locale];
    return [
      reportCopy.report,
      `${reportCopy.date}: ${timestamp}`,
      detail.title,
      `${reportCopy.result}: ${calculation.correct ? detail.correct : detail.incorrect}`,
      "",
      `${detail.original}: ${calculation.expression}`,
      `${detail.why}: ${arithmeticExplanation(calculation, locale)}`,
      ...(calculation.correction ? [`${detail.correction}: ${calculation.correction}`] : []),
      "",
      detail.note,
      detail.scope,
      "",
    ].join("\n");
  }
  const copy = {
    en: { report: "RUFACT REPORT", date: "Analysis date", result: "Result", basis: "Basis", text: "ANALYZED TEXT", review: "SOURCE CHECK", claims: "IDENTIFIED CLAIMS", sources: "SOURCES FOUND", queries: "Search queries", important: "IMPORTANT", warning: "Automated checking can be wrong. Before sharing important information, verify it against primary sources." },
    ru: { report: "ОТЧЁТ RUFACT", date: "Дата анализа", result: "Результат", basis: "Основание", text: "АНАЛИЗИРУЕМЫЙ ТЕКСТ", review: "ПРОВЕРКА ПО ИСТОЧНИКАМ", claims: "ВЫДЕЛЕННЫЕ УТВЕРЖДЕНИЯ", sources: "НАЙДЕННЫЕ ИСТОЧНИКИ", queries: "Поисковые запросы", important: "ВАЖНО", warning: "Автоматическая проверка может ошибаться. Прежде чем делиться важной информацией, сверьте её с первоисточниками." },
    uz: { report: "RUFACT HISOBOTI", date: "Tahlil sanasi", result: "Natija", basis: "Asos", text: "TAHLIL QILINGAN MATN", review: "MANBALAR BO‘YICHA TEKSHIRUV", claims: "AJRATILGAN DA’VOLAR", sources: "TOPILGAN MANBALAR", queries: "Qidiruv so‘rovlari", important: "MUHIM", warning: "Avtomatik tekshiruv xato qilishi mumkin. Muhim ma’lumotni ulashishdan oldin uni birlamchi manbalar bilan solishtiring." },
  }[locale];
  const verdict = describeVerdict(result, locale);
  const verdictText = verdictCopy[locale];
  const lines = [
    copy.report,
    `${copy.date}: ${timestamp}`,
    `${copy.result}: ${verdict.headline}`,
    `${copy.basis}: ${verdict.basisLabel}`,
    verdict.description,
    "",
    copy.text,
    analyzedText,
  ];

  if (verdict.basis === "statistical") {
    // The classifier rates wording only; its score is never exported as a probability.
    lines.push("", verdictText.styleSummary.toLocaleUpperCase(localeTag[locale]),
      result.label === "FAKE" ? verdictText.styleFake : verdictText.styleReal, verdictText.styleLimit);
    const quotes = styleSignalQuotes(result, analyzedText);
    if (quotes.length) lines.push("", verdictText.styleSignals, ...quotes.map(quote => `• «${quote}»`));
  }

  if (result.geminiReview?.status === "complete") {
    const review = result.geminiReview;
    const detailCopy = claimCopy[locale];
    lines.push(
      "",
      copy.review,
      review.explanation,
      ...(review.coverage === "partial" ? [detailCopy.partialCoverage] : []),
      "",
      copy.claims,
    );

    const claims = [...review.claims].sort((left, right) => {
      const rank = (claim: typeof left) => claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED" ? 0
        : claim.assessment === "MIXED" ? 1 : claim.assessment === "UNVERIFIED" ? 2 : 3;
      return rank(left) - rank(right);
    });
    for (const [index, claim] of claims.entries()) {
      lines.push(
        `${index + 1}. [${claimKindCopy[locale][claim.kind]} · ${claimAssessmentCopy[locale][claim.assessment]}]`,
        `   ${detailCopy.claim}: «${claim.quote}»`,
        `   ${detailCopy.why}: ${claim.explanation}`,
      );
      const evidence = resolveClaimEvidence(claim.evidence, review.sources);
      const correctionEvidence = claim.kind === "FACTUAL" && claim.assessment === "CONTRADICTED"
        ? resolveClaimEvidence(claim.correction?.evidence, review.sources) : [];
      for (const item of evidence) {
        lines.push(`   ${detailCopy.evidence}: «${item.quote}»`,
          `   ${detailCopy.source}: ${item.source.title}`, `   ${item.source.url}`);
      }
      if (claim.correction?.text && correctionEvidence.length) {
        lines.push(`   ${detailCopy.correction}: ${claim.correction.text}`);
        for (const item of correctionEvidence) {
          lines.push(`   ${detailCopy.correctionEvidence}: «${item.quote}»`,
            `   ${detailCopy.source}: ${item.source.title}`, `   ${item.source.url}`);
        }
      }
    }

    lines.push("", copy.sources);
    for (const [index, source] of review.sources.entries()) {
      const href = safeSourceHref(source);
      if (href) lines.push(`${index + 1}. ${source.title}`, `   ${href}`);
    }
    lines.push("", `${copy.queries}: ${review.searchQueries.join(" · ")}`);
  }

  lines.push(
    "",
    copy.important,
    copy.warning,
    ...(result.geminiReview?.status === "complete" ? [methodNoteOf(result.geminiReview.model, locale)] : []),
  );

  return `${lines.join("\n")}\n`;
}
