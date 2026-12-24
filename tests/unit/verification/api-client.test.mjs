import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { endOfLongWait, parseRetryAfter } from "#src/shared/retry-after.ts";
import { AnalysisRequestError, analyzeText } from "#src/modules/verification/client/analyze-text.ts";
import { getPublicVerdict } from "#src/modules/verification/domain/analysis.ts";
import { readClaimEvidence } from "#src/modules/verification/domain/claim-evidence.ts";
import { claimsCoverShortText, restoreClaimQuote } from "#src/modules/verification/domain/claim-text.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { requestGeminiAssessment } from "#src/modules/verification/infrastructure/gemini-judge.ts";

const TEST_TEXT =
  "Вода кипит при 100 градусах Цельсия при нормальном атмосферном давлении.";

test("marks sources as checked and removes the manual-search fallback", async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body));
    assert.equal(request.useGemini, true);
    assert.equal(request.locale, "uz");

    return Response.json({
      label: "REAL",
      confidence: 0.82,
      geminiReview: {
        status: "complete",
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
        promptVersion: "misinfo-tavily-v3",
        label: "REAL",
        certainty: "high",
        agreesWithPrimary: true,
        explanation:
          "Найденные источники подтверждают утверждение для указанного нормального давления.",
        warningSigns: [],
        claims: [
          {
            id: "claim-1",
            quote: TEST_TEXT.slice(0, -1),
            kind: "FACTUAL",
            assessment: "SUPPORTED",
            explanation:
              "Формулировка соответствует справочным данным при нормальном атмосферном давлении.",
            needsExternalVerification: false,
          },
        ],
        externalSourcesChecked: true,
        searchQueries: ["температура кипения воды нормальное давление"],
        sources: [
          {
            id: "source-1",
            title: "Справочник по температуре кипения воды",
            url: "https://example.org/water-boiling-point",
          },
        ],
      },
    });
  };

  try {
    const result = await analyzeText(TEST_TEXT, { useGemini: true });

    assert.equal(result.geminiReview?.status, "complete");
    assert.equal(result.meta?.externalSourcesChecked, true);
    assert.equal(result.sourceReview, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

const ORIGINAL_CLAIM = "Samarkand is the capital of Uzbekistan.";
const SOURCE_PASSAGE = "The capital of Uzbekistan is Tashkent, not Samarkand.";
const CLAIM_SOURCE = { id: "source-1", title: "Client round-trip reference", url: "https://example.org/client-reference", content: SOURCE_PASSAGE };
const CLAIM_REASON = "The supplied reference names Tashkent, not Samarkand, as the capital.";

async function validatedClaimReview(text = ORIGINAL_CLAIM, quote = text, options = {}) {
  const source = options.source ?? CLAIM_SOURCE;
  const passage = options.passage ?? source.content;
  const correction = options.correction === undefined
    ? { text: "Tashkent is the capital of Uzbekistan.", evidence: [{ sourceId: source.id, quote: passage }] }
    : options.correction;
  const payload = { label: "FAKE", certainty: "high", coverage: "complete", explanation: CLAIM_REASON, warningSigns: [],
    claims: [{ quote, kind: "FACTUAL", assessment: "CONTRADICTED", explanation: CLAIM_REASON,
      evidence: [{ sourceId: source.id, quote: passage }], correction }] };
  const review = await requestGeminiAssessment({
    text, locale: "en", model: DEFAULT_GEMINI_MODEL, apiKey: "client-round-trip-mock-key",
    evidence: { query: text, sources: [source] },
    fetchImpl: async () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(payload) }] } }] }),
  });
  assert.equal(review.status, "complete");
  return { ...review, agreesWithPrimary: null };
}

function sourceOnlyResponse(review) {
  return { label: "UNSURE", confidence: 0,
    meta: { engine: "unavailable", engineVersion: "client-source-only-test", externalSourcesChecked: false, inputLanguage: "uz" },
    geminiReview: review };
}

test("modern source-only reviews survive server-to-client whitespace, NFC and punctuation normalization", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const [text, quote, source, passage] of [
      [ORIGINAL_CLAIM, ORIGINAL_CLAIM.slice(0, -1), CLAIM_SOURCE, SOURCE_PASSAGE],
      [ORIGINAL_CLAIM.replace("is the", "is  the"), ORIGINAL_CLAIM, CLAIM_SOURCE, SOURCE_PASSAGE],
      [ORIGINAL_CLAIM.replace("is the", "is\tthe"), ORIGINAL_CLAIM, CLAIM_SOURCE, SOURCE_PASSAGE],
      ["Samarkand is the capital of Cafe\u0301 Republic.", "Samarkand is the capital of Café Republic.",
        { ...CLAIM_SOURCE, content: "The capital of Cafe\u0301 Republic is\nTashkent, not Samarkand." },
        "The capital of Café Republic is Tashkent, not Samarkand."],
    ]) {
      const review = await validatedClaimReview(text, quote, { source, passage });
      globalThis.fetch = async () => Response.json(sourceOnlyResponse(review));
      const result = await analyzeText(text, { locale: "en", useGemini: true });
      assert.equal(result.geminiReview?.status, "complete");
      assert.equal(getPublicVerdict(result).label, "FAKE");
      assert.equal(getPublicVerdict(result).basis, "sources");
      assert.equal(result.meta.externalSourcesChecked, true);
      assert.equal(result.geminiReview.claims[0].quote, text);
      assert.equal(result.geminiReview.claims[0].evidence[0].quote, source.content);
      assert.equal(result.sourceReview, undefined);
    }
  } finally { globalThis.fetch = originalFetch; }
});

test("client restores benign formatting on modern wire claims without changing their original wording", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const text = ORIGINAL_CLAIM.replace("is the", "is  the");
    const review = await validatedClaimReview(text);
    review.claims[0].quote = ORIGINAL_CLAIM.slice(0, -1);
    globalThis.fetch = async () => Response.json(sourceOnlyResponse(review));
    const result = await analyzeText(text, { locale: "en", useGemini: true });
    assert.equal(result.geminiReview?.status, "complete");
    assert.equal(result.geminiReview.claims[0].quote, text);
    assert.equal(getPublicVerdict(result).label, "FAKE");
  } finally { globalThis.fetch = originalFetch; }
});

test("an invalid optional server correction becomes null and preserves the validated contradiction", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const review = await validatedClaimReview(ORIGINAL_CLAIM, ORIGINAL_CLAIM, {
      correction: { text: "Tashkent is the capital of Uzbekistan.", evidence: [{ sourceId: CLAIM_SOURCE.id, quote: "This quotation does not occur in the source content." }] },
    });
    assert.equal(review.claims[0].correction, null);
    globalThis.fetch = async () => Response.json(sourceOnlyResponse(review));
    const result = await analyzeText(ORIGINAL_CLAIM, { locale: "en", useGemini: true });
    assert.equal(result.geminiReview?.status, "complete");
    assert.equal(result.geminiReview.claims[0].correction, null);
    assert.equal(getPublicVerdict(result).label, "FAKE");
    assert.deepEqual(result.geminiReview.claims[0].evidence, [{ sourceId: CLAIM_SOURCE.id, quote: SOURCE_PASSAGE }]);
  } finally { globalThis.fetch = originalFetch; }
});

test("modern client still rejects entity-only, negation, direction and number changes", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const [text, badQuote] of [
      ["Uzbekistan is capital of Tashkent", "Tashkent"],
      ["Tashkent is not the capital of Uzbekistan.", "Tashkent is the capital of Uzbekistan."],
      ["Uzbekistan is capital of Tashkent", "Tashkent is capital of Uzbekistan"],
      ["The population was 2.5 million in 2020.", "The population was 2.5 million in 2021."],
    ]) {
      const review = await validatedClaimReview(text, text, { correction: null });
      review.claims[0].quote = badQuote;
      globalThis.fetch = async () => Response.json(sourceOnlyResponse(review));
      const result = await analyzeText(text, { locale: "en", useGemini: true });
      assert.notEqual(result.geminiReview?.status, "complete");
      assert.equal(getPublicVerdict(result).label, "UNSURE");
      assert.equal(result.meta.externalSourcesChecked, false);
    }
  } finally { globalThis.fetch = originalFetch; }
});

test("normalized quotations cannot escape partial-grapheme boundaries", () => {
  const content = "Reference a\u0301\u030a follows in the source.";
  const quote = "Reference á";
  assert.equal(restoreClaimQuote(quote, content), null);
  assert.equal(readClaimEvidence([{ sourceId: CLAIM_SOURCE.id, quote }], [{ ...CLAIM_SOURCE, content }]), null);
  assert.equal(restoreClaimQuote("Reference á\u030a", content), "Reference a\u0301\u030a");
});

test("claim formatting normalization preserves signs, decimal punctuation, apostrophes and sentence type", () => {
  assert.equal(restoreClaimQuote("Tashkent is the capital.", "Tashkent is the capital?", true), null);
  assert.equal(restoreClaimQuote("Tashkent is the capital?", "Tashkent is the capital!", true), null);
  assert.equal(restoreClaimQuote("Tashkent is the capital", "Tashkent is the capital?", true), "Tashkent is the capital?");
  assert.equal(claimsCoverShortText(["5 degrees", "10 maximum"], "-5 degrees; 10 maximum"), false);
  assert.equal(claimsCoverShortText(["2", "5 degrees", "10 maximum"], "2.5 degrees; 10 maximum"), false);
  assert.equal(claimsCoverShortText(["O", "zbekiston", "Tashkent"], "O'zbekiston; Tashkent"), false);
  assert.equal(claimsCoverShortText(["-5 degrees", "10 maximum"], "-5 degrees; 10 maximum."), true);
});

test("request failures are classified by HTTP status and keep Retry-After", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const [status, kind, headers, retryAfterSeconds] of [
      [429, "rate-limited", { "Retry-After": "42" }, 42],
      [429, "rate-limited", {}, null],
      [400, "rejected", {}, null],
      [403, "rejected", {}, null],
      [413, "rejected", {}, null],
      [415, "rejected", {}, null],
      [503, "unavailable", {}, null],
      // A platform gateway timeout is a slow check, not an outage.
      [504, "timeout", {}, null],
      [408, "timeout", {}, null],
      [500, "unavailable", {}, null],
    ]) {
      globalThis.fetch = async () => Response.json({ error: "Сервис недоступен" }, { status, headers });
      await assert.rejects(() => analyzeText(TEST_TEXT), error => error instanceof AnalysisRequestError &&
        error.kind === kind && error.status === status && error.retryAfterSeconds === retryAfterSeconds);
    }
    globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
    await assert.rejects(() => analyzeText(TEST_TEXT), error => error instanceof AnalysisRequestError && error.kind === "network");
    globalThis.fetch = async () => new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } });
    await assert.rejects(() => analyzeText(TEST_TEXT), error => error instanceof AnalysisRequestError &&
      error.kind === "unavailable" && /invalid shape/u.test(error.message));
  } finally { globalThis.fetch = originalFetch; }
});

test("the client timer reports a timeout, not a cancellation", async t => {
  const originalFetch = globalThis.fetch;
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    globalThis.fetch = (_input, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });
    const pending = analyzeText("Tashkent is the capital of Uzbekistan.");
    t.mock.timers.tick(32_000);
    await assert.rejects(pending, error => error instanceof AnalysisRequestError && error.kind === "timeout");
    const controller = new AbortController();
    const stopped = analyzeText("Tashkent is the capital of Uzbekistan.", { signal: controller.signal });
    controller.abort();
    await assert.rejects(stopped, error => error instanceof AnalysisRequestError && error.kind === "cancelled");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Retry-After accepts delta-seconds and HTTP dates and ignores anything else", () => {
  const now = Date.parse("2026-12-04T10:00:00Z");
  assert.equal(parseRetryAfter("0", now), 0);
  assert.equal(parseRetryAfter(" 120 ", now), 120);
  assert.equal(parseRetryAfter("Fri, 04 Dec 2026 10:01:30 GMT", now), 90);
  for (const value of [null, "", "-5", "1.5", "soon", "999999", "Fri, 04 Dec 2026 09:00:00 GMT"]) {
    assert.equal(parseRetryAfter(value, now), null, String(value));
  }
});

test("only a wait of more than two minutes is told as the time when it ends", () => {
  const noon = Date.parse("2026-12-24T12:00:00Z");
  const clock = time => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(new Date(time));
  for (const seconds of [null, 0, 40, 120]) assert.equal(endOfLongWait(seconds, noon), null, String(seconds));
  for (const [header, end] of [["180", "2026-12-24T12:03:00Z"], ["43200", "2026-12-25T00:00:00Z"], ["86400", "2026-12-25T12:00:00Z"]]) {
    // The clock of a visitor may be some seconds wrong.
    for (const wrong of [-20_000, -1_000, 0, 1_000, 20_000]) assert.equal(endOfLongWait(parseRetryAfter(header), noon + wrong), clock(end), `${header} ${wrong}`);
  }
});

test("a caller can stop waiting and the request is aborted, not left running", async () => {
  const originalFetch = globalThis.fetch;
  try {
    let requestSignal;
    globalThis.fetch = (_input, init) => new Promise((_resolve, reject) => {
      requestSignal = init.signal;
      init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    });
    const controller = new AbortController();
    const pending = analyzeText(TEST_TEXT, { signal: controller.signal });
    controller.abort();
    await assert.rejects(pending, error => error instanceof AnalysisRequestError && error.kind === "cancelled");
    assert.equal(requestSignal.aborted, true);

    let called = false;
    globalThis.fetch = async () => { called = true; return Response.json({}); };
    await assert.rejects(() => analyzeText(TEST_TEXT, { signal: AbortSignal.abort() }),
      error => error instanceof AnalysisRequestError && error.kind === "cancelled");
    assert.equal(called, false);
  } finally { globalThis.fetch = originalFetch; }
});

test("a source review the client cannot validate is reported as invalid, not silently dropped", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const review = await validatedClaimReview();
    review.claims[0].quote = "A quote that is not in the submitted text";
    for (const base of [sourceOnlyResponse(review), { label: "REAL", confidence: 0.7, geminiReview: review,
      meta: { engine: "external-model", engineVersion: "test", language: "en", externalSourcesChecked: false } }]) {
      globalThis.fetch = async () => Response.json(base);
      const result = await analyzeText(ORIGINAL_CLAIM, { locale: "en", useGemini: true });
      assert.deepEqual(result.geminiReview, { status: "unavailable", provider: "gemini", reason: "invalid-response" });
      assert.equal(result.meta.externalSourcesChecked, false);
      assert.notEqual(getPublicVerdict(result).basis, "sources");
    }
  } finally { globalThis.fetch = originalFetch; }
});
