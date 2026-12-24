import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { analyzeText } from "#src/modules/verification/client/analyze-text.ts";
import { getPublicVerdict } from "#src/modules/verification/domain/analysis.ts";
import { buildAnalysisReport } from "#src/modules/verification/ui/view-model/analysis-report.ts";
import { describeVerdict } from "#src/modules/verification/ui/view-model/verdict-presentation.ts";

const text = "Trump has six wives";
const review = (label) => ({
  status: "complete", provider: "gemini", model: "test-model",
  promptVersion: "misinfo-tavily-v3", label, certainty: "medium",
  agreesWithPrimary: label === "UNSURE" ? null : label === "REAL",
  explanation: "Retrieved evidence contradicts the claim about six wives.",
  warningSigns: [], externalSourcesChecked: true, searchQueries: [text],
  claims: [{ id: "claim-1", quote: text, kind: "FACTUAL",
    assessment: label === "UNSURE" ? "UNVERIFIED" : "CONTRADICTED",
    explanation: "The cited reference does not support the number in this claim.",
    needsExternalVerification: label === "UNSURE" }],
  sources: [{ id: "source-1", title: "Example reference", url: "https://example.org/reference" }],
});
const statistical = {
  label: "REAL", confidence: 0.62,
  meta: { engine: "external-model", engineVersion: "english-test-model", language: "en", externalSourcesChecked: false },
};

test("contradicting sources lead the public conclusion, not statistical REAL", () => {
  const result = { ...statistical, geminiReview: review("FAKE") };
  assert.deepEqual(getPublicVerdict(result), {
    basis: "sources", label: "FAKE", confidence: null, certainty: "medium",
    explanation: result.geminiReview.explanation,
  });
  const report = buildAnalysisReport({ result, analyzedText: text, timestamp: "test", locale: "en" });
  assert.match(report, /Result: The claim is contradicted by sources/);
  assert.match(report, /Basis: Source check/);
  // The statistical REAL score is neither the headline nor a separate percentage line.
  assert.doesNotMatch(report, /REAL|FAKE|62%|Statistical signal/);
});

test("mixed/insufficient sources remain UNSURE even with a strong statistical prediction", () => {
  assert.equal(getPublicVerdict({ ...statistical, confidence: 0.99, geminiReview: review("UNSURE") }).label, "UNSURE");
  assert.equal(getPublicVerdict(statistical).basis, "statistical");
  assert.equal(getPublicVerdict({ label: "UNSURE", confidence: 0,
    meta: { engine: "unavailable", engineVersion: "no-model", externalSourcesChecked: false } }).confidence, null);
});

test("client accepts a source-only result and preserves English model metadata", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ ...statistical, geminiReview: review("FAKE") });
    const english = await analyzeText(text, { locale: "ru", useGemini: true });
    assert.equal(english.meta.language, "en");
    assert.equal(getPublicVerdict(english).label, "FAKE");
    const sourceOnly = { ...review("FAKE"), agreesWithPrimary: null };
    globalThis.fetch = async () => Response.json({
      label: "UNSURE", confidence: 0,
      meta: { engine: "unavailable", engineVersion: "no-model", externalSourcesChecked: false },
      geminiReview: sourceOnly,
    });
    const parsed = await analyzeText(text, { locale: "en", useGemini: true });
    assert.equal(parsed.geminiReview.status, "complete");
    assert.equal(getPublicVerdict(parsed).label, "FAKE");
  } finally { globalThis.fetch = originalFetch; }
});

test("client rejects UNSURE with a fabricated percentage or model status", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ ...statistical, label: "UNSURE" });
    await assert.rejects(() => analyzeText(text), /invalid shape/);
  } finally { globalThis.fetch = originalFetch; }
});

const LOCALES = ["en", "ru", "uz"];
const RAW_LABELS = /\b(?:REAL|FAKE|UNSURE)\b|%|HIGH RISK|LOW RISK|ВЫСОКИЙ РИСК|НИЗКИЙ РИСК|YUQORI XAVF|PAST XAVF|НЕЯСНО|NOANIQ/u;
const unavailableResult = (reason, meta = {}) => ({
  label: "UNSURE", confidence: 0,
  meta: { engine: "unavailable", engineVersion: "no-model", externalSourcesChecked: false, ...meta },
  ...(reason ? { geminiReview: { status: "unavailable", provider: "gemini", reason } } : {}),
});

test("public verdict text never exposes raw labels or statistical percentages", () => {
  const cases = [
    statistical,
    { ...statistical, label: "FAKE", confidence: 0.99 },
    { ...statistical, geminiReview: review("FAKE") },
    { ...statistical, geminiReview: review("REAL") },
    { ...statistical, geminiReview: review("UNSURE") },
    ...["timeout", "invalid-response", "search-rate-limited", "not-configured", "no-search-results", "blocked"].map(reason => unavailableResult(reason)),
    unavailableResult(null),
  ];
  for (const locale of LOCALES) {
    for (const result of cases) {
      const view = describeVerdict(result, locale);
      assert.doesNotMatch(`${view.headline} ${view.description} ${view.basisLabel}`, RAW_LABELS, `${locale}: ${view.headline}`);
    }
  }
});

test("statistical results say that sources were not checked and stay neutral", () => {
  for (const [locale, headline] of [["en", "Not checked against sources"], ["ru", "Проверка по источникам не выполнена"], ["uz", "Manbalar bo‘yicha tekshirilmadi"]]) {
    for (const label of ["REAL", "FAKE"]) {
      const view = describeVerdict({ ...statistical, label }, locale);
      assert.equal(view.basis, "statistical");
      assert.equal(view.headline, headline);
      assert.equal(view.tone, "neutral");
    }
  }
  const failed = describeVerdict({ ...statistical, geminiReview: { status: "unavailable", provider: "gemini", reason: "timeout" } }, "en");
  assert.equal(failed.basis, "statistical");
  assert.match(failed.description, /took too long/u);
  // A failed source check that fell back to the style model keeps its failure flag and retry advice.
  assert.equal(failed.failure, "timeout");
  assert.match(failed.description, /Try again later\./u);
  const demo = describeVerdict({ ...statistical, meta: { engine: "demo-heuristic", engineVersion: "demo-heuristic-v1" } }, "en");
  assert.match(demo.description, /Demo mode/u);
  assert.doesNotMatch(demo.description, /statistical model/u);
});

test("source headlines follow the validated claims, not the model's own label", () => {
  const contradicted = describeVerdict({ ...statistical, geminiReview: review("FAKE") }, "ru");
  assert.equal(contradicted.headline, "Утверждение противоречит источникам");
  assert.equal(contradicted.tone, "contradicted");
  const twoClaims = review("FAKE");
  twoClaims.claims = [...twoClaims.claims, { ...twoClaims.claims[0], id: "claim-2", assessment: "SUPPORTED" }];
  assert.equal(describeVerdict({ ...statistical, geminiReview: twoClaims }, "en").headline, "One of the claims is contradicted by sources");
  const bothFalse = review("FAKE");
  bothFalse.claims = [...bothFalse.claims, { ...bothFalse.claims[0], id: "claim-2" }];
  assert.equal(describeVerdict({ ...statistical, geminiReview: bothFalse }, "ru").headline, "Несколько утверждений противоречат источникам");
  assert.equal(describeVerdict({ ...statistical, geminiReview: review("UNSURE") }, "uz").headline, "Xulosa uchun dalillar yetarli emas");
});

test("an inconclusive source check says why, in the terms of the claim list", () => {
  const base = review("UNSURE");
  const claim = base.claims[0];
  const withClaims = claims => ({ ...statistical, geminiReview: { ...base, claims } });
  const opinion = describeVerdict(withClaims([{ ...claim, kind: "OPINION", assessment: "NOT_APPLICABLE" }]), "ru");
  assert.equal(opinion.headline, "В тексте только мнения");
  assert.equal(opinion.tone, "neutral");
  assert.doesNotMatch(opinion.description, /не подтверждают и не опровергают/u);
  assert.equal(describeVerdict(withClaims([]), "en").headline, "No claims to check");
  const some = describeVerdict(withClaims([{ ...claim, assessment: "SUPPORTED" }, { ...claim, id: "claim-2", assessment: "UNVERIFIED" }]), "en");
  assert.equal(some.headline, "Only some claims are supported");
  assert.doesNotMatch(some.description, /neither confirm nor refute/u);
  assert.equal(describeVerdict(withClaims([{ ...claim, assessment: "MIXED" }]), "uz").headline, "Manbalar farq qiladi");
  assert.equal(describeVerdict(withClaims([claim]), "ru").headline, "Недостаточно данных для вывода");
  const partialFalse = describeVerdict({ ...statistical, geminiReview: { ...review("FAKE"), coverage: "partial" } }, "en");
  assert.equal(partialFalse.tone, "contradicted");
  assert.match(partialFalse.description, /Only part of the text was checked/u);
  assert.doesNotMatch(partialFalse.description, /No overall conclusion/u);
});

test("technical failures are distinguished from a missing source conclusion in every locale", () => {
  for (const locale of LOCALES) {
    for (const reason of ["timeout", "upstream-error", "rate-limited", "search-error", "search-rate-limited", "invalid-response"]) {
      const view = describeVerdict(unavailableResult(reason), locale);
      assert.equal(view.failure, reason);
      assert.equal(view.headline, { en: "Source check did not finish", ru: "Проверка по источникам не завершилась", uz: "Manbalar bo‘yicha tekshiruv yakunlanmadi" }[locale]);
    }
    for (const reason of ["not-configured", "no-search-results", "blocked", null]) {
      const view = describeVerdict(unavailableResult(reason), locale);
      assert.equal(view.failure, null);
      assert.equal(view.headline, { en: "No source-based conclusion", ru: "Нет вывода по источникам", uz: "Manbalar bo‘yicha xulosa yo‘q" }[locale]);
      // Never ask the person to switch on a control the page does not offer.
      assert.doesNotMatch(view.description, /Enable|Включите|yoqing/u);
    }
  }
});
