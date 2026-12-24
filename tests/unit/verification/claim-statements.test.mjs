import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { requestAnalysisAssessment } from "#src/modules/verification/server/check.ts";
import { DEFAULT_GEMINI_MODEL } from "#src/modules/verification/domain/models.ts";
import { reportsStatement } from "#src/modules/verification/domain/attribution.ts";
import { describesOtherEvent, findingOf, withLead } from "#src/modules/verification/domain/finding.ts";
import { analyzeText } from "#src/modules/verification/client/analyze-text.ts";

// Deterministic fixtures only: fetch is replaced, so no provider is contacted.
const CASES = {
  uz: { lang: "uz", text: "Vazir benzin narxi tushganini aytdi.", said: "Vazir matbuot anjumanida benzin narxi tushganini aytdi.", fact: "Benzin narxi bu oy haqiqatan ham tushdi.", against: "Benzin narxi bu oy tushmadi, aksincha oshdi." },
  "uz-cyrl": { lang: "uz", text: "Вазир бензин нархи тушганини айтди.", said: "Вазир матбуот анжуманида бензин нархи тушганини айтди.", fact: "Бензин нархи бу ой ҳақиқатан ҳам тушди.", against: "Бензин нархи бу ой тушмади, аксинча ошди." },
  ru: { lang: "ru", text: "Министр заявил, что цена бензина снизилась.", said: "На пресс-конференции министр заявил, что цена бензина снизилась.", fact: "Цена бензина в этом месяце действительно снизилась.", against: "Цена бензина в этом месяце выросла, а не снизилась." },
  en: { lang: "en", text: "The minister said that the price of petrol fell.", said: "At a press conference the minister said that the price of petrol fell.", fact: "The price of petrol did fall this month.", against: "The price of petrol rose this month." },
};
const WORDS = { uz: "Manbalarda bu haqda yozilgan.", ru: "Об этом написано в источниках.", en: "The sources write about this." };

async function check(name, { assessment, evidence = [], statement, kind = "FACTUAL", correction = null, event, problem, text, ...options }) {
  const { lang, said, fact, against } = CASES[name];
  const claim = text ?? CASES[name].text;
  const pages = [said, fact, against].map((content, index) => ({ title: `Page ${index + 1}`, url: `https://example.org/${index + 1}`, content }));
  const bodies = [], searches = [];
  let findings = null;
  const result = await requestAnalysisAssessment({
    text: claim, locale: lang, inputLanguage: lang, tavilyApiKey: "tvly-test-only", geminiApiKey: "gemini-test-only", model: DEFAULT_GEMINI_MODEL,
    record: () => {}, findings: seen => { findings = seen; }, ...options,
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body);
      if (String(url).includes("tavily")) { searches.push(body.query); return Response.json({ query: body.query, results: pages }); }
      bodies.push(body);
      const item = { quote: claim, kind, assessment, explanation: WORDS[lang], evidence, correction, ...(statement === undefined ? {} : { statement }), ...(event ? { event } : {}), ...(problem ? { problem } : {}) };
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({
        label: "REAL", certainty: "high", coverage: "complete", explanation: WORDS[lang], warningSigns: [], claims: [item] }) }] } }] });
    },
  });
  return { result, findings, claim: result.claims?.[0], bodies, searches, schema: bodies[0]?.generationConfig.responseFormat.text.schema.properties.claims.items, system: bodies[0]?.systemInstruction.parts[0].text };
}
const passage = (name, which) => [{ sourceId: `source-${{ said: 1, fact: 2, against: 3 }[which]}`, quote: CASES[name][which] }];
const said = (name, made = "YES") => ({ made, evidence: made === "UNKNOWN" ? [] : passage(name, "said") });

test("a text that reports somebody's words is recognised in every language, and an announcement or a country name is not", () => {
  for (const { text } of Object.values(CASES)) assert.ok(reportsStatement(text), text);
  for (const text of ["Vazirning so‘zlariga ko‘ra, benzin arzonlashdi.", "По словам министра, бензин подешевел.", "According to the minister, petrol is cheaper."]) assert.ok(reportsStatement(text), text);
  for (const text of ["The United States joined the treaty.", "The Organization of Turkic States met in Tashkent.", "JSST pandemiya tugaganini e’lon qildi.", "Toshkent O‘zbekistonning poytaxti.", "Президент подписал указ.", "Aytmatov Qirg‘izistonda tug‘ilgan."]) assert.equal(reportsStatement(text), false, text);
});

test("\"they said it\" and \"it is true\" are answered apart, by the same rules in every language", async () => {
  for (const name of Object.keys(CASES)) {
    for (const [content, made, assessment, label, verdict, authenticity] of [
      ["SUPPORTED", "YES", "SUPPORTED", "REAL", "SUPPORTED", "secondary-only"],
      ["CONTRADICTED", "YES", "MIXED", "UNSURE", "CONTRADICTED", "secondary-only"],
      ["UNVERIFIED", "YES", "UNVERIFIED", "UNSURE", "UNVERIFIED", "secondary-only"],
      ["SUPPORTED", "UNKNOWN", "UNVERIFIED", "UNSURE", "UNVERIFIED", "not-found"],
      ["CONTRADICTED", "UNKNOWN", "CONTRADICTED", "FAKE", "CONTRADICTED", "not-found"],
      ["UNVERIFIED", "UNKNOWN", "UNVERIFIED", "UNSURE", "UNVERIFIED", "not-found"],
      ["UNVERIFIED", "NO", "CONTRADICTED", "FAKE", "CONTRADICTED", "denied"],
    ]) {
      const evidence = content === "SUPPORTED" ? passage(name, "fact") : content === "CONTRADICTED" ? passage(name, "against") : [];
      const { result, claim, findings } = await check(name, { assessment: content, evidence, statement: said(name, made) });
      const at = `${name} ${content} ${made}`;
      assert.deepEqual([claim.assessment, result.label], [assessment, label], at);
      assert.deepEqual(findings, [{ id: "claim-1", status: "CHECKED", verdict, authenticity }], at);
      assert.equal(claim.evidence.length, evidence.length + (made === "UNKNOWN" ? 0 : 1), at);
      assert.notEqual(result.certainty, "high", at);
    }
  }
});

test("an opinion that was really voiced is never shown as confirmed: the judge may have taken a false fact for an opinion", async () => {
  for (const name of Object.keys(CASES)) {
    const made = await check(name, { kind: "OPINION", assessment: "NOT_APPLICABLE", statement: said(name) });
    assert.deepEqual([made.claim.kind, made.claim.assessment, made.result.label], ["FACTUAL", "UNVERIFIED", "UNSURE"], name);
    assert.match(made.claim.explanation, /haqiqatan aytilgan.*fikr yoki taxmin|действительно было сказано.*мнение или прогноз|really said.*opinion or a forecast/u);
    assert.equal(made.claim.evidence[0].quote, CASES[name].said, "The passage that shows it was said stays visible");
    assert.deepEqual(made.findings, [{ id: "claim-1", status: "OPINION", verdict: null, authenticity: "secondary-only" }], name);
    const unknown = await check(name, { kind: "OPINION", assessment: "NOT_APPLICABLE", statement: said(name, "UNKNOWN") });
    assert.deepEqual([unknown.claim.assessment, unknown.result.label], ["UNVERIFIED", "UNSURE"], name);
  }
});

test("a passage that shows it was said never proves that it is true, and a \"yes\" or \"no\" needs a passage", async () => {
  // The judge calls the content true and quotes nothing for it.
  const bare = await check("en", { assessment: "SUPPORTED", evidence: [], statement: said("en") });
  assert.deepEqual([bare.claim.assessment, bare.result.label, bare.bodies.length], ["UNVERIFIED", "UNSURE", 2]);
  for (const made of ["YES", "NO"]) {
    for (const evidence of [[], [{ sourceId: "source-1", quote: "The minister never said anything of the kind." }], "none"]) {
      const { claim, findings } = await check("en", { assessment: "UNVERIFIED", statement: { made, evidence } });
      assert.deepEqual([claim.assessment, findings[0].authenticity], ["UNVERIFIED", "not-found"], made);
    }
  }
});

test("the code's rules about years and numbers hold for a reported statement too", async () => {
  const { claim } = await check("en", { text: "The minister said that petrol cost 9,500 soums in 2019.", assessment: "SUPPORTED", evidence: passage("en", "fact"), statement: said("en") });
  assert.equal(claim.assessment, "UNVERIFIED");
  assert.match(claim.explanation, /2019/u);
});

test("only a text that reports somebody's words is asked about them, and an answer without the field still counts", async () => {
  const reported = await check("ru", { assessment: "SUPPORTED", evidence: passage("ru", "fact") });
  assert.ok(reported.schema.required.includes("statement") && reported.system.includes("statement.made"));
  assert.equal(reported.result.label, "REAL");
  const plain = await check("ru", { text: "Цена бензина снизилась.", assessment: "SUPPORTED", evidence: passage("ru", "fact") });
  assert.deepEqual(plain.schema.required, ["quote", "kind", "assessment", "explanation", "evidence", "correction"]);
  assert.doesNotMatch(plain.system, /statement\.made|fill in event|fill in problem/u);
  // A field nobody asked for is still an unusable answer.
  assert.equal((await check("ru", { text: "Цена бензина снизилась.", assessment: "SUPPORTED", evidence: passage("ru", "fact"), statement: null })).result.reason, "invalid-response");
});

test("a settled \"they said it, but it is not true\" is not searched for again; an open one is", async () => {
  let written = 0;
  const secondSearch = { model: "writer", reserveCredit: async () => "ok", writeQuery: async () => { written += 1; return null; } };
  await check("en", { assessment: "CONTRADICTED", evidence: passage("en", "against"), statement: said("en"), secondSearch });
  assert.equal(written, 0);
  await check("en", { kind: "OPINION", assessment: "NOT_APPLICABLE", statement: said("en"), secondSearch });
  assert.equal(written, 0, "An opinion is not worth a second search credit");
  await check("en", { assessment: "UNVERIFIED", statement: said("en"), secondSearch });
  assert.ok(written > 0);
});

test("the browser accepts every outcome", async () => {
  const original = globalThis.fetch;
  try {
    for (const name of Object.keys(CASES)) for (const made of ["YES", "NO", "UNKNOWN"]) for (const content of ["SUPPORTED", "CONTRADICTED", "UNVERIFIED", "NOT_APPLICABLE"]) {
      const evidence = content === "SUPPORTED" ? passage(name, "fact") : content === "CONTRADICTED" ? passage(name, "against") : [];
      const { result } = await check(name, { assessment: content, evidence, statement: said(name, made), kind: content === "NOT_APPLICABLE" ? "OPINION" : "FACTUAL" });
      globalThis.fetch = async () => Response.json({ label: "UNSURE", confidence: 0, signals: [], evidence: [], geminiReview: { ...result, agreesWithPrimary: null },
        meta: { engine: "unavailable", engineVersion: "test", inputLanguage: CASES[name].lang, externalSourcesChecked: true } });
      const shown = await analyzeText(CASES[name].text, { locale: CASES[name].lang, useGemini: true });
      assert.equal(shown.geminiReview?.label, result.label, `${name} ${made} ${content}`);
      globalThis.fetch = original;
    }
  } finally { globalThis.fetch = original; }
});

const SAME = { actor: "SAME", action: "SAME", place: "SAME", date: "SAME", number: "NOT_STATED" };
test("with the comparison switched on, passages about another event settle nothing, and one wrong detail still does", async () => {
  const text = "Цена бензина снизилась.";
  const other = { actor: "DIFFERENT", action: "SAME", place: "DIFFERENT", date: "DIFFERENT", number: "DIFFERENT" };
  for (const [assessment, evidence] of [["SUPPORTED", passage("ru", "fact")], ["CONTRADICTED", passage("ru", "against")]]) {
    const { claim, schema } = await check("ru", { text, assessment, evidence, event: other, problem: "NONE", compareEvents: true });
    assert.equal(claim.assessment, "UNVERIFIED");
    assert.ok(schema.required.includes("event") && schema.required.includes("problem"));
    assert.equal((await check("ru", { text, assessment, evidence, event: { ...SAME, date: "DIFFERENT" }, problem: "NONE", compareEvents: true })).claim.assessment, assessment);
  }
  assert.equal(describesOtherEvent({ ...SAME, number: "DIFFERENT", actor: "DIFFERENT", place: "DIFFERENT" }), false, "A number alone does not make another event");
});

test("an outdated or misleading claim is \"not confirmed\" in public, says why, and keeps its own name inside", async () => {
  const words = { uz: /ilgari to‘g‘ri/u, ru: /Раньше это было верно/u, en: /true earlier/u };
  for (const [name, text] of [["uz", "Benzin narxi pasaydi."], ["ru", "Цена бензина снизилась."], ["en", "The price of petrol fell."]]) {
    const { claim, result, findings } = await check(name, { text, assessment: "CONTRADICTED", evidence: passage(name, "against"), event: SAME, problem: "OUTDATED", compareEvents: true });
    assert.deepEqual([claim.assessment, result.label, findings[0].verdict], ["UNVERIFIED", "UNSURE", "OUTDATED"]);
    assert.match(claim.explanation, words[name]);
  }
  const bare = await check("en", { text: "The price of petrol fell.", assessment: "UNVERIFIED", event: SAME, problem: "MISLEADING", compareEvents: true });
  assert.equal(bare.findings[0].verdict, "UNVERIFIED", "Without a passage the name is not used");
});

test("an explanation keeps whole sentences and never grows past what the browser takes", () => {
  const long = `${"word ".repeat(110)}end. Second sentence.`;
  assert.equal(withLead("Lead.", long), "Lead.");
  assert.equal(withLead("Lead.", "First. Second."), "Lead. First. Second.");
  assert.equal(withLead(undefined, "First."), "First.");
  assert.deepEqual(findingOf({ id: "claim-1", kind: "OPINION", assessment: "NOT_APPLICABLE" }), { id: "claim-1", status: "OPINION", verdict: null });
});
