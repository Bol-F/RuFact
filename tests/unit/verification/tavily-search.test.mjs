import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { plainSourceText, requestTavilyEvidence } from "#src/modules/verification/infrastructure/tavily-search.ts";

const TEST_KEY = "tvly-test-only-key";
const TEST_TEXT =
  "Учёные заявили, что горячая вода полностью очищает организм от токсинов.";

test("sends a server-authenticated Tavily request and validates sources", async () => {
  let capturedInput;
  let capturedInit;
  const result = await requestTavilyEvidence({
    text: TEST_TEXT,
    locale: "uz",
    apiKey: TEST_KEY,
    fetchImpl: async (input, init) => {
      capturedInput = input;
      capturedInit = init;
      return Response.json({
        query: TEST_TEXT,
        results: [
          {
            title: "Медицинский обзор",
            url: "https://example.org/medical-review",
            content: "Доказательств полного очищения организма горячей водой нет.",
            score: 0.91,
          },
          {
            title: "Небезопасная ссылка",
            url: "javascript:alert(1)",
            content: "Этот результат должен быть отброшен.",
          },
          {
            title: "URL с учётными данными",
            url: "https://user:password@example.org/private",
            content: "Этот результат также должен быть отброшен.",
          },
        ],
      });
    },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.evidence, {
    query: TEST_TEXT,
    sources: [
      {
        id: "source-1",
        title: "Медицинский обзор",
        url: "https://example.org/medical-review",
        content: "Доказательств полного очищения организма горячей водой нет.",
      },
    ],
  });

  const headers = new Headers(capturedInit.headers);
  const bodyText = String(capturedInit.body);
  const body = JSON.parse(bodyText);
  assert.equal(String(capturedInput), "https://api.tavily.com/search");
  assert.equal(headers.get("authorization"), `Bearer ${TEST_KEY}`);
  assert.equal(headers.get("content-type"), "application/json");
  assert.equal(bodyText.includes(TEST_KEY), false);
  assert.equal(body.search_depth, "basic");
  assert.equal(body.language, "uz");
  assert.equal(body.max_results, 6);
  assert.equal(body.include_raw_content, false);
  assert.equal(body.safe_search, true);
  assert.equal("include_domains" in body, false);
  assert.equal("include_domains_mode" in body, false);
});

test("keeps social media and user-upload pages out of the evidence", async () => {
  let body;
  const page = (url) => ({ title: url, url, content: "Тошкент — Ўзбекистон пойтахти." });
  const kept = [
    "https://kun.uz/news/1",
    "https://uz.wikipedia.org/wiki/Toshkent",
    // Other sites whose names only look like an excluded one.
    "https://notinstagram.com/article",
    "https://instagram.com.example.org/article",
  ];
  const dropped = [
    "https://instagram.com/p/abc",
    "https://WWW.Instagram.com/p/def",
    "https://m.facebook.com/post/1",
    "https://t.me/s/some_channel/10",
    "https://www.youtube.com/watch?v=abc",
    "https://x.com/someone/status/1",
    "https://huggingface.co/datasets/someone/dump",
    "https://www.dreamstime.com/photo-1",
    "https://vk.com./wall-1",
  ];
  const result = await requestTavilyEvidence({
    text: TEST_TEXT,
    apiKey: TEST_KEY,
    fetchImpl: async (_input, init) => {
      body = JSON.parse(init.body);
      return Response.json({ query: TEST_TEXT, results: [...dropped, ...kept].map(page) });
    },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.evidence.sources.map((source) => [source.id, source.url]),
    kept.map((url, index) => [`source-${index + 1}`, url]));
  // The search itself is asked to skip them, so other pages take their places (Tavily accepts up to 150).
  for (const domain of ["instagram.com", "facebook.com", "t.me", "huggingface.co"]) {
    assert.equal(body.exclude_domains.includes(domain), true, domain);
  }
  assert.equal(body.exclude_domains.length <= 150, true);
});

test("a search that found only social media pages has no results", async () => {
  const result = await requestTavilyEvidence({
    text: TEST_TEXT,
    apiKey: TEST_KEY,
    fetchImpl: async () => Response.json({
      query: TEST_TEXT,
      results: [{ title: "Пост", url: "https://www.instagram.com/p/abc", content: "Пост о токсинах." }],
    }),
  });
  assert.deepEqual(result, { ok: false, reason: "no-search-results" });
});

test("empty preferred domains do not send an invalid domain mode", async () => {
  let body;
  await requestTavilyEvidence({
    text: TEST_TEXT,
    apiKey: TEST_KEY,
    preferredDomains: [],
    fetchImpl: async (_input, init) => {
      body = JSON.parse(init.body);
      return Response.json({ query: TEST_TEXT, results: [] });
    },
  });
  assert.equal("include_domains" in body, false);
  assert.equal("include_domains_mode" in body, false);
});

test("maps exhausted credits and empty results to typed failures", async () => {
  const rateLimited = await requestTavilyEvidence({
    text: TEST_TEXT,
    apiKey: TEST_KEY,
    fetchImpl: async () => new Response("quota", { status: 432 }),
  });
  const empty = await requestTavilyEvidence({
    text: TEST_TEXT,
    apiKey: TEST_KEY,
    fetchImpl: async () => Response.json({ query: TEST_TEXT, results: [] }),
  });

  assert.deepEqual(rateLimited, { ok: false, reason: "search-rate-limited" });
  assert.deepEqual(empty, { ok: false, reason: "no-search-results" });
});

test("aborts a slow Tavily request", async () => {
  let sawAbort = false;
  const result = await requestTavilyEvidence({
    text: TEST_TEXT,
    apiKey: TEST_KEY,
    timeoutMs: 5,
    fetchImpl: (_input, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          "abort",
          () => {
            sawAbort = true;
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        );
      }),
  });

  assert.equal(sawAbort, true);
  assert.deepEqual(result, { ok: false, reason: "search-error" });
});

test("Markdown escapes and footnote links are not words of the page", async () => {
  assert.equal(plainSourceText("we use virtually every part of the brain, and that \\[most of] the brain is active"),
    "we use virtually every part of the brain, and that [most of] the brain is active");
  assert.equal(plainSourceText("mamluklardan kelib chiqqan edi[\\[12\\]](#cite_note-14)[\\[13\\]](#cite_note-15). Xorazmiylar"), "mamluklardan kelib chiqqan edi. Xorazmiylar");
  assert.equal(plainSourceText("yil[[3]](#cite_note-3) va[4](#fn4) oxiri"), "yil va oxiri");
  assert.equal(plainSourceText("5\\.5 foiz, \\-5 daraja, 2\\*3, a\\_b, \\#1"), "5.5 foiz, -5 daraja, 2*3, a_b, #1");
  // A backslash that escapes nothing, an ordinary link and plain brackets stay as they are.
  assert.equal(plainSourceText("C:\\Users [1] [manba](https://gov.uz/a) [qarang](#bolim-nomi-juda-uzun)"), "C:\\Users [1] [manba](https://gov.uz/a) [qarang](#bolim-nomi-juda-uzun)");
  const started = performance.now();
  plainSourceText(`${"[\\[".repeat(50_000)}${"\\".repeat(100_000)}`);
  assert.ok(performance.now() - started < 2_000);

  const result = await requestTavilyEvidence({
    text: TEST_TEXT, locale: "uz", apiKey: TEST_KEY,
    fetchImpl: async () => Response.json({ query: TEST_TEXT, results: [{ title: "Manba", url: "https://example.org/a",
      content: `  and that \\[most of] the brain is active[\\[7\\]](#cite_note-7). ${"x".repeat(3_000)}` }] }),
  });
  assert.equal(result.ok, true);
  assert.ok(result.evidence.sources[0].content.startsWith("and that [most of] the brain is active. xxx"));
  assert.equal(result.evidence.sources[0].content.length, 1_500);
});
