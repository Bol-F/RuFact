import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { withReferencePages } from "#src/modules/verification/application/check-engine.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { FORECAST_RULE, referencePagesRule } from "#src/modules/verification/application/judge-prompt.ts";
import { referencePause, referenceQuery, referenceTitles, referenceUserAgent, wikipediaProvider } from "#src/modules/verification/infrastructure/wikipedia-search.ts";

const requestReferencePages = async (question) => {
  const finding = await wikipediaProvider.find({ language: "uz", ...question });
  return finding.status === "found" ? finding.pages : [];
};

// Deterministic fixtures only: fetch is replaced, so neither Wikipedia nor any provider is contacted.
const EXTRACT = "Udoytepa, Odeytepa — qad. shahar xarobasi. Amudaryo boʻyidagi Forob temir yoʻl stansiyasidan 30 km shimolida joylashgan. " +
  "Maydoni 20 gektarga yaqin. Xarobada arxeologik qazishmalar oʻtkazilgan, sopol idishlar va tangalar topilgan. Shahar XII asrgacha mavjud boʻlgan. " +
  "Udoytepa atrofida qadimgi sugʻorish tarmoqlarining izlari saqlanib qolgan.";
// Longer than a page's "short opening", so that only the test about short openings reads a page from its start.
assert.ok(EXTRACT.length > 300);
const LONG = "Forob — Toshkentning shimoli-gʻarbidagi qadimiy voha va shahar. ".repeat(40);
const json = (query) => Response.json({ query });

/** A stand-in for the encyclopedia: one answer for the word search, one for pages opened by name, one for a whole page. */
function encyclopedia({ search = [], named = {}, whole = {} } = {}) {
  const asked = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(String(input));
    const kind = url.searchParams.has("gsrsearch") ? "search" : url.searchParams.has("exintro") ? "named" : "whole";
    asked.push({ kind, url, init });
    if (kind === "search") return json({ pages: search });
    if (kind === "named") return json(named);
    return json({ pages: [whole[url.searchParams.get("titles")] ?? { title: url.searchParams.get("titles"), missing: true }] });
  };
  return { fetchImpl, asked };
}

test("the search words are the longer words and the years, in Latin, joined with OR", () => {
  assert.equal(referenceQuery("Udoytepa — Forob temir yo'l stansiyasidan 30 km shimolida joylashgan."),
    "Udoytepa OR Forob OR temir OR yoʻl OR stansiyasidan OR shimolida OR joylashgan");
  assert.equal(referenceQuery("Amir Temur 1336-yilda tug‘ilgan"), "Amir OR Temur OR 1336 OR yilda OR tugʻilgan");
  // Cyrillic text is searched in Latin, as the encyclopedia is written.
  assert.match(referenceQuery("Амир Темур 1336 йилда туғилган"), /^Amir OR Temur OR 1336 OR yilda OR tug.ilgan$/u);
  assert.equal(referenceQuery("a b 12 !!"), "");
  assert.equal(referenceQuery("so'z ".repeat(40) + Array.from({ length: 30 }, (_, i) => `uzunsoz${i}`).join(" ")).split(" OR ").length, 12);
});

test("the names of a text are opened as pages, without their case endings, in the order they stand", () => {
  assert.deepEqual(referenceTitles("Oʻzbekistonning poytaxti Samarqand shahridir."), ["Oʻzbekiston", "Oʻzbekistonning", "Samarqand"]);
  // Names side by side are tried together and each alone.
  assert.deepEqual(referenceTitles("O'zbekiston Xitoy va Eron bilan quruqlik chegarasiga ega."), ["Oʻzbekiston Xitoy", "Oʻzbekiston", "Xitoy", "Eron"]);
  assert.deepEqual(referenceTitles("Amir Temurning qabri Samarqandda joylashgan."),
    ["Amir Temurning", "Amir Temur", "Amir", "Temur", "Temurning", "Samarqand", "Samarqandda"]);
  // The first word of a sentence is a name as far as this goes: "Suv" opens the page about water.
  assert.deepEqual(referenceTitles("Suv 100 darajada qaynaydi."), ["Suv"]);
  assert.deepEqual(referenceTitles("BMTga 1992-yilda a'zo bo'lgan."), ["BMT", "BMTga"]);
  assert.match(referenceTitles("Ўзбекистоннинг пойтахти Самарқанд шаҳридир.").join("|"), /^O.zbekiston\|O.zbekistonning\|Samarqand$/u);
  assert.deepEqual(referenceTitles("hech qanday nom yoʻq, 1336 ham."), []);
  assert.equal(referenceTitles(Array.from({ length: 30 }, (_, i) => `Shahar${String.fromCharCode(97 + i % 26)}x`).join(", ")).length, 8);
});

test("the best search result comes first, then the first name that has a page; no page comes twice", async () => {
  referencePause.until = 0;
  const { fetchImpl, asked } = encyclopedia({
    search: [
      { index: 2, title: "Forob", extract: LONG },
      { index: 1, title: "Termiz", extract: `${EXTRACT} Termiz haqida.` },
      { index: 3, title: "Roʻyxat", extract: LONG, pageprops: { disambiguation: "" } },
    ],
    named: {
      normalized: [{ from: "oʻzbekiston Xitoy", to: "Oʻzbekiston Xitoy" }],
      redirects: [{ from: "Xitoy", to: "Xitoy Xalq Respublikasi" }],
      pages: [
        { title: "Xitoy Xalq Respublikasi", extract: `${EXTRACT} Xitoy haqida.` },
        { title: "Oʻzbekiston Xitoy", missing: true },
        { title: "Eron", extract: LONG },
        { title: "Oʻzbekiston", extract: `${EXTRACT} Oʻzbekiston haqida.`, fullurl: "https://evil.example/x" },
      ],
    },
  });
  const pages = await requestReferencePages({ text: "Oʻzbekiston Xitoy va Eron bilan quruqlik chegarasiga ega.", fetchImpl });
  assert.deepEqual(pages.map(page => page.title), ["Termiz — Vikipediya", "Oʻzbekiston — Vikipediya"]);
  // The address is built from the title; none from the answer is used.
  assert.equal(pages[1].url, "https://uz.wikipedia.org/wiki/O%CA%BBzbekiston");
  assert.deepEqual(asked.map(request => request.kind).sort(), ["named", "search"]);
  const search = asked.find(request => request.kind === "search");
  assert.equal(search.url.origin + search.url.pathname, "https://uz.wikipedia.org/w/api.php");
  assert.equal(search.url.searchParams.get("gsrsearch"), "Oʻzbekiston OR Xitoy OR Eron OR bilan OR quruqlik OR chegarasiga");
  assert.equal(asked.find(request => request.kind === "named").url.searchParams.get("titles"), "Oʻzbekiston Xitoy|Oʻzbekiston|Xitoy|Eron");
  assert.equal(search.init.credentials, "omit");
  assert.equal(search.init.redirect, "error");
  assert.equal(search.init.headers["User-Agent"], "reference-lookup-bot/1.0");

  // The same page found both ways is given once, and the next one takes its place.
  const twice = encyclopedia({
    search: [{ index: 1, title: "Udoytepa", extract: EXTRACT }, { index: 2, title: "Forob", extract: LONG }],
    named: { pages: [{ title: "Udoytepa", extract: EXTRACT }] },
  });
  const both = await requestReferencePages({ text: "Udoytepa Forob stansiyasidan shimolida joylashgan.", fetchImpl: twice.fetchImpl });
  assert.deepEqual(both.map(page => page.title), ["Udoytepa — Vikipediya", "Forob — Vikipediya"]);
  assert.equal(both[1].content.length, 1500);
});

test("a page that opens with one line or with nothing is read from its start", async () => {
  referencePause.until = 0;
  const { fetchImpl, asked } = encyclopedia({
    search: [{ index: 1, title: "Rabinjon", extract: "" }, { index: 2, title: "Qisqa", extract: "Bir qator." }],
    whole: { Rabinjon: { title: "Rabinjon", extract: `== Tarixi ==\n${EXTRACT}` } },
  });
  const pages = await requestReferencePages({ text: "rabinjon shahri samarqanddan gʻarbda joylashgan.", fetchImpl });
  // The second page stays one line long, which is too little to be a source.
  assert.deepEqual(pages.map(page => page.title), ["Rabinjon — Vikipediya"]);
  assert.equal(pages[0].content, `== Tarixi == ${EXTRACT}`);
  assert.deepEqual(asked.filter(request => request.kind === "whole").map(request => request.url.searchParams.get("titles")).sort(), ["Qisqa", "Rabinjon"]);
});

test("any failure gives fewer pages or none and never throws", async () => {
  const text = "Udoytepa Forob stansiyasidan shimolida joylashgan.";
  for (const fetchImpl of [
    async () => new Response("no", { status: 500 }),
    async () => new Response("not json"),
    async () => Response.json({ query: { pages: "x" } }),
    async () => Response.json({ batchcomplete: true }),
    async () => new Response("x".repeat(100_000)),
    async () => { throw new Error("network"); },
  ]) {
    referencePause.until = 0;
    assert.deepEqual(await requestReferencePages({ text, fetchImpl }), []);
  }
  // One of the two questions failing leaves the other's pages.
  const half = async (input) => new URL(String(input)).searchParams.has("gsrsearch")
    ? new Response("no", { status: 500 }) : json({ pages: [{ title: "Udoytepa", extract: EXTRACT }] });
  assert.deepEqual((await requestReferencePages({ text, fetchImpl: half })).map(page => page.title), ["Udoytepa — Vikipediya"]);
  let called = false;
  assert.deepEqual(await requestReferencePages({ text: "!!", fetchImpl: async () => { called = true; return json({ pages: [] }); } }), []);
  assert.equal(called, false);
});

test("after 'too many requests' the encyclopedia is left alone for the time it named", async () => {
  referencePause.until = 0;
  let calls = 0;
  const refused = async () => { calls += 1; return new Response("slow down", { status: 429, headers: { "retry-after": "30" } }); };
  const text = "Udoytepa Forob stansiyasidan shimolida joylashgan.";
  assert.deepEqual(await requestReferencePages({ text, fetchImpl: refused, now: () => 1_000 }), []);
  assert.equal(calls, 2);
  assert.equal(referencePause.until, 31_000);
  assert.deepEqual(await requestReferencePages({ text, fetchImpl: refused, now: () => 20_000 }), []);
  assert.equal(calls, 2);
  const open = encyclopedia({ search: [{ index: 1, title: "Udoytepa", extract: EXTRACT }] });
  assert.equal((await requestReferencePages({ text, fetchImpl: open.fetchImpl, now: () => 31_000 })).length, 1);
  // A wait that is missing or absurd is replaced by a sane one.
  referencePause.until = 0;
  await requestReferencePages({ text, fetchImpl: async () => new Response("", { status: 429, headers: { "retry-after": "86400" } }), now: () => 0 });
  assert.equal(referencePause.until, 300_000);
  referencePause.until = 0;
  await requestReferencePages({ text, fetchImpl: async () => new Response("", { status: 429 }), now: () => 0 });
  assert.equal(referencePause.until, 60_000);
  referencePause.until = 0;
});

test("the lookup names the service only when the owner gave a contact address", () => {
  assert.equal(referenceUserAgent(undefined), "reference-lookup-bot/1.0");
  assert.equal(referenceUserAgent(""), "reference-lookup-bot/1.0");
  assert.equal(referenceUserAgent(" https://example.org/about "), "RuFactBot/1.0 (https://example.org/about)");
  assert.equal(referenceUserAgent("owner@example.org"), "RuFactBot/1.0 (owner@example.org)");
  for (const bad of ["x", "http://example.org", "example.org", "https://example.org/a b", "https://example.org/) (x", "owner@example.org\r\nX-Evil: 1",
    `https://example.org/${"a".repeat(200)}`]) assert.equal(referenceUserAgent(bad), "reference-lookup-bot/1.0", bad);
});

test("reference pages follow the search results, at most two, and never repeat a result", () => {
  const evidence = { query: "q", sources: [
    { id: "source-1", title: "A", url: "https://gov.uz/a", content: "a".repeat(20) },
    { id: "source-2", title: "Udoytepa", url: "https://uz.wikipedia.org/wiki/Udoytepa", content: "b".repeat(20) },
  ] };
  const page = (name) => ({ title: `${name} — Vikipediya`, url: `https://uz.wikipedia.org/wiki/${encodeURIComponent(name)}`, content: `${name} haqida maqola matni.` });
  const merged = withReferencePages(evidence, [page("Udoytepa"), page("Forob"), page("Oʻzbekiston"), page("Toʻrtinchi")]);
  assert.deepEqual(merged.sources.map(source => source.id), ["source-1", "source-2", "source-3", "source-4"]);
  assert.deepEqual(merged.sources.slice(2).map(source => source.title), ["Forob — Vikipediya", "Oʻzbekiston — Vikipediya"]);
  assert.equal(merged.query, "q");
  assert.equal(evidence.sources.length, 2);
  assert.deepEqual(withReferencePages(evidence, []), evidence);
});

const TEXT = "Udoytepa — Amudaryo boʻyidagi Forob temir yoʻl stansiyasidan 30 km shimolida joylashgan.";
const reply = (sourceId) => ({
  label: "REAL", certainty: "high", coverage: "complete", explanation: "Ensiklopediya maqolasi buni tasdiqlaydi.", warningSigns: [],
  claims: [{ quote: TEXT, kind: "FACTUAL", assessment: "SUPPORTED", explanation: "Ensiklopediya maqolasi buni tasdiqlaydi.",
    evidence: [{ sourceId, quote: "Amudaryo boʻyidagi Forob temir yoʻl stansiyasidan 30 km shimolida joylashgan." }], correction: null }],
});
async function check({ inputLanguage = "uz", lookup = true, sourceId = "source-2", search = [{ index: 1, title: "Udoytepa", extract: EXTRACT }],
  webTitle = "Yangilik", webContent = "Bu xabar boshqa mavzu haqida yozilgan." } = {}) {
  referencePause.until = 0;
  const seen = { wikipedia: 0, instruction: "", sources: "" };
  const wiki = encyclopedia({ search });
  const result = await requestAnalysisAssessment({
    text: TEXT, locale: "uz", inputLanguage, tavilyApiKey: "tvly-test-only-key", geminiApiKey: "gemini-test-only-key",
    model: DEFAULT_GEMINI_MODEL, record: () => {}, ...(lookup ? { providers: [wikipediaProvider] } : {}),
    fetchImpl: async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://api.tavily.com/")) return Response.json({ query: "q", results: [{ title: webTitle, url: "https://kun.uz/news/1", content: webContent }] });
      if (url.startsWith("https://uz.wikipedia.org/")) { seen.wikipedia++; return wiki.fetchImpl(input, init); }
      const body = JSON.parse(init.body);
      seen.instruction = body.systemInstruction.parts[0].text;
      seen.sources = JSON.stringify(body.contents);
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(reply(sourceId)) }] } }] });
    },
  });
  return { result, seen };
}

test("an Uzbek claim the web search missed is confirmed from the encyclopedia page, which is listed as a source", async () => {
  const { result, seen } = await check();
  assert.equal(seen.wikipedia, 2);
  assert.ok(seen.instruction.includes(referencePagesRule(["source-2"])));
  assert.ok(seen.instruction.includes("only source-2 is an Uzbek Wikipedia page"));
  assert.ok(seen.instruction.includes(FORECAST_RULE));
  assert.ok(seen.sources.includes("Udoytepa — Vikipediya"));
  assert.equal(result.label, "REAL");
  // A page anyone can edit is the only source quoted, so the answer is not shown as the most certain kind.
  assert.equal(result.certainty, "medium");
  assert.deepEqual(result.sources.map(source => source.url), ["https://kun.uz/news/1", "https://uz.wikipedia.org/wiki/Udoytepa"]);
  assert.equal(result.claims[0].evidence[0].sourceId, "source-2");
});

test("the encyclopedia is asked only for Uzbek text, only when the lookup is given, and its failure changes nothing", async () => {
  for (const options of [{ inputLanguage: "ru" }, { inputLanguage: "en" }, { lookup: false }]) {
    const { result, seen } = await check({ ...options, sourceId: "source-1" });
    assert.equal(seen.wikipedia, 0);
    assert.ok(!seen.instruction.includes("Uzbek Wikipedia page"));
    // The model's quotation is not in the only source. Asked twice, it is kept as "not confirmed".
    assert.equal(result.label, "UNSURE");
  }
  const none = await check({ search: [], sourceId: "source-1" });
  assert.equal(none.seen.wikipedia, 2);
  assert.ok(!none.seen.instruction.includes("Uzbek Wikipedia page"));
  assert.equal(none.result.label, "UNSURE");
});

test("a web page that calls itself Wikipedia is not named to the model as an encyclopedia page", async () => {
  // The web result quotes the claim itself and carries the encyclopedia's title suffix.
  const spoofed = await check({ webTitle: "Udoytepa — Vikipediya", webContent: EXTRACT, sourceId: "source-1" });
  assert.ok(spoofed.seen.instruction.includes("only source-2 is an Uzbek Wikipedia page"));
  assert.ok(!spoofed.seen.instruction.includes("source-1 is an Uzbek"));
  // The same page reached the search as well, so no encyclopedia page was added and no rule about one is given.
  const alone = await check({ webTitle: "Udoytepa — Vikipediya", webContent: EXTRACT, sourceId: "source-1", search: [] });
  assert.ok(!alone.seen.instruction.includes("Uzbek Wikipedia page"));
  assert.equal(alone.result.label, "REAL");
  assert.equal(alone.result.certainty, "high");
  assert.equal(referencePagesRule(["source-7", "source-8"]).startsWith("Of the sources, only source-7 and source-8 are Uzbek Wikipedia pages"), true);
});

test("only plain words of the text leave for the encyclopedia", () => {
  const text = "Amir Temur 1336-yilda tug'ilgan. Aloqa: +998 90 123 45 67, karta 8600 1234 5678 9012, pochta ism.familiya@example.org, " +
    "https://example.org/maxfiy?token=abc12345 @shaxsiy_kanal parol Qwerty12345 AA1234567 " + "a".repeat(300);
  const query = referenceQuery(text);
  assert.equal(query, "Amir OR Temur OR 1336 OR yilda OR tugʻilgan OR Aloqa OR karta OR pochta OR parol");
  for (const title of referenceTitles(text)) assert.match(title, /^(?:Amir Temur|Amir|Temur|Aloqa)$/u);
  // Two years side by side are not a phone number.
  assert.equal(referenceQuery("Samarqand 1925-1930-yillarda poytaxt"), "Samarqand OR 1925 OR 1930 OR yillarda OR poytaxt");
  // Apostrophes are trimmed without rescanning: a word with a long run of them inside costs no more than its length.
  const started = performance.now();
  referenceQuery(`soʻz ${"a" + "ʻ".repeat(200_000) + "b"}`);
  referenceQuery(`${"1 ".repeat(100_000)} ${"x@".repeat(50_000)} ${"@".repeat(100_000)}`);
  assert.ok(performance.now() - started < 2_000, `${Math.round(performance.now() - started)} ms`);
});

test("a page title is never longer than the browser accepts, and a page is checked like a search result", async () => {
  referencePause.until = 0;
  const long = "T".repeat(227);
  const { fetchImpl } = encyclopedia({ search: [
    { index: 1, title: `${long}x`, extract: EXTRACT },
    { index: 2, title: long, extract: EXTRACT },
    { index: 3, title: "Ikki   qator\n sarlavha", extract: `${EXTRACT} Yana.` },
  ] });
  const pages = await requestReferencePages({ text: "udoytepa forob stansiyasidan shimolida joylashgan.", fetchImpl });
  assert.deepEqual(pages.map(page => page.title), [`${long} — Vikipediya`, "Ikki qator sarlavha — Vikipediya"]);
  assert.equal(pages[0].title.length, 240);
  assert.equal(pages[1].url, "https://uz.wikipedia.org/wiki/Ikki_qator_sarlavha");

  const evidence = { query: "q", sources: [
    { id: "source-1", title: "Udoytepa", url: "https://uz.m.wikipedia.org/wiki/Udoytepa?useskin=vector#Tarixi", content: "b".repeat(20) },
  ] };
  const page = (title, url) => ({ title, url, content: "Maqola matni shu yerda." });
  const merged = withReferencePages(evidence, [
    page("Udoytepa — Vikipediya", "https://uz.wikipedia.org/wiki/Udoytepa"),          // the mobile address of the same page is already a source
    page("x".repeat(241), "https://uz.wikipedia.org/wiki/Uzun"),
    page("   ", "https://uz.wikipedia.org/wiki/Bosh"),
    page("Xavfli", "javascript:alert(1)"),
    page("Ochiq", "http://uz.wikipedia.org/wiki/Ochiq"),
    page("Forob — Vikipediya", "https://uz.wikipedia.org/wiki/Forob"),
  ]);
  assert.deepEqual(merged.sources.map(source => source.title), ["Udoytepa", "Forob — Vikipediya"]);
});
