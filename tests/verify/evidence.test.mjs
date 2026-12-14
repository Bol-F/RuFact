import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { selectClaims } from "../../lib/verify/claims.ts";
import { supportFailure, validateAssessment } from "../../lib/verify/evidence.ts";
import { originGroups } from "../../lib/verify/independence.ts";
import { prepareText } from "../../lib/verify/text-prep.ts";

const today = "2026-03-04";
const decision = "Oʻzbekiston Prezidenti 12 foiz miqdorida qaror imzoladi.";
const changed = decision.replace("12", "22");
const speech = "Oʻzbekiston Prezidenti «Maktablar ochiladi» dedi.";
const url = "https://president.uz/uz/lists/view/";

function evaluate(text, pages, options = {}) {
  const { quote = text, verdict = "SUPPORTED", reference = today } = options;
  const [claim] = selectClaims(prepareText(text), today, { maxClaims: 3, maxCreditsPerCheck: 5 }).claims;
  assert.ok(claim);
  const read = pages.map((p, i) => ({ title: "Fixture", provenance: "page", url: url + i,
    ...(typeof p === "string" ? { text: p } : p) }));
  return validateAssessment(claim, read, { verdict, citations: [{ index: 0, quote,
    stance: verdict === "CONTRADICTED" ? "refutes" : "supports" }] }, today, reference);
}

test("a full official sentence is required even when the model returns a verbatim substring", () => {
  assert.equal(evaluate(decision, ["Kirish. " + decision]).result.verdict, "SUPPORTED");
  assert.equal(evaluate(decision, [{ text: decision, title: "Yolgʻon xabar" }]).result.verdict, "UNVERIFIED");
  assert.equal(evaluate(decision, [decision + " " + decision]).result.verdict, "UNVERIFIED");
  for (const page of [
    "If " + decision, "It is false that " + decision, "Слух: " + decision,
    decision + " Ushbu xabar yolgʻon.", "«" + decision + "» Бу ёлғон.",
    decision + " Это ложь.", decision + " This is false.",
    decision.replace(".", "?"), decision + " Bu xabar tasdiqlanmadi.",
    "«" + decision + "»", "Taxminan " + decision,
  ]) {
    assert.equal(evaluate(decision, [page], { quote: decision.slice(0, -1) }).result.verdict, "UNVERIFIED", page);
  }
});

test("a guessed quotation outside the supplied passage is rejected", () => {
  const text = "Kirish. " + decision;
  const hidden = evaluate(decision, [{ text, passages: ["Kirish."] }]);
  assert.equal(hidden.result.verdict, "UNVERIFIED");
  assert.equal(hidden.rejected, 1);
  assert.equal(evaluate(decision, [{ text, passages: [decision] }]).result.verdict, "SUPPORTED");
});

test("strict support retains mathematical signs, operators, units and repeated quantities", () => {
  for (const [claim, quote] of [
    ["Tarif:−12 foiz.", "Tarif:12 foiz."],
    ["Tarif < 12 foiz.", "Tarif > 12 foiz."],
    ["Tarif +12 foiz.", "Tarif −12 foiz."],
    ["Tarif 12 dollar.", "Tarif 12 yevro."],
    ["Tarif 12 va 12 foiz.", "Tarif 12 foiz."],
    ["Tarif 10.000 soʻm.", "Tarif 10.000 soʻm."],
    ["The rate is 12%.", "The rate is 12% if approved."],
  ]) assert.ok(supportFailure(claim, quote, claim.startsWith("The") ? "en" : "uz"), quote);
  assert.equal(supportFailure("Yangi qaror imzolandi.", "Янги қарор имзоланди.", "uz"), null);
});

test("an omitted opposing passage prevents either decisive verdict", () => {
  const negative = decision.replace("imzoladi", "imzolamadi");
  for (const page of [changed, negative, "Bu yolgʻon: " + decision]) {
    const { result } = evaluate(decision, [decision, page]);
    assert.equal(result.verdict, "UNVERIFIED", page);
    assert.deepEqual(result.reasons, ["unreported-conflict"]);
  }
  const hiddenDenial = evaluate(decision, [decision, decision + " Bu yolgʻon."]);
  assert.equal(hiddenDenial.result.verdict, "UNVERIFIED");
  const refute = { verdict: "CONTRADICTED", quote: changed };
  assert.equal(evaluate(decision, [changed], refute).result.verdict, "CONTRADICTED");
  assert.equal(evaluate(decision, [changed, decision], refute).result.verdict, "UNVERIFIED");
  assert.equal(evaluate(decision, [decision + " " + changed]).result.verdict, "UNVERIFIED");
  assert.equal(evaluate(decision, [decision, { text: changed, provenance: "snippet" }]).result.verdict, "SUPPORTED");
  assert.equal(evaluate(decision, [decision, { text: changed, url: "https://example.org/news" }]).result.verdict, "SUPPORTED");
  assert.equal(evaluate(decision, [decision, "Soliq tushumi 22 foiz miqdorida."]).result.verdict, "SUPPORTED");
});

test("contradiction needs a single localized, unambiguous change", () => {
  const refuted = (claim, quote) => evaluate(claim, [quote], { verdict: "CONTRADICTED", quote }).result;
  const negative = decision.replace("imzoladi", "imzolamadi");
  const past = refuted(decision, negative);
  assert.equal(past.verdict, "CONTRADICTED");
  assert.equal(past.evidence[0].mismatch, "polarity");
  assert.equal(refuted(negative, negative.replace("12", "22")).verdict, "UNVERIFIED");
  assert.equal(refuted(decision, changed.replace("22", "taxminan 22")).verdict, "UNVERIFIED");
  assert.equal(refuted(decision, changed.replace("22", "12.3")).verdict, "UNVERIFIED");
  assert.equal(refuted(decision.replace("12", ">12"), changed.replace("22", ">22")).verdict, "UNVERIFIED");
  assert.equal(refuted(decision, changed.replace("foiz", "dollar")).verdict, "UNVERIFIED");
  assert.equal(refuted(decision, "Agar " + changed).verdict, "UNVERIFIED");
});

test("quoted words require an attached speaker and never establish the underlying event", () => {
  const words = "Maktablar ochiladi";
  const { result } = evaluate(speech, [speech], { quote: words });
  assert.equal(result.authenticity, "primary");
  assert.equal(result.scope, "statement-made");
  for (const page of [
    speech.replace("Prezidenti", "Prezidenti haqida muxbir"),
    speech.replace("dedi", "demadi"),
    speech.replace("«", "«Balki "),
    speech.replace("«", "«Hech qachon "),
  ]) {
    const attempt = evaluate(speech, [page], { quote: words }).result;
    assert.equal(attempt.verdict, "UNVERIFIED", page);
    assert.notEqual(attempt.authenticity, "primary");
  }
  for (const claim of [speech.replace("Prezidenti", "Prezidenti haqida muxbir"), speech.replace(" dedi", "")]) {
    assert.equal(evaluate(claim, [claim]).result.verdict, "UNVERIFIED");
  }
});

test("denial of speaking requires the same quoted words and no omitted confirmation", () => {
  const denied = speech.replace("dedi", "demadi");
  const refute = quote => ({ quote, verdict: "CONTRADICTED" });
  const { result } = evaluate(speech, [denied], refute(denied));
  assert.equal(result.scope, "statement-made");
  assert.equal(result.authenticity, "denied");
  assert.equal(result.verdict, "CONTRADICTED");
  assert.equal(evaluate(speech, [denied, speech], refute(denied)).result.verdict, "UNVERIFIED");
  const different = speech.replace("ochiladi", "ochilmaydi");
  assert.equal(evaluate(speech, [different], refute(different)).result.verdict, "UNVERIFIED");
});

test("relative expressions require a matching publication anchor and invalid dates abstain", () => {
  for (const text of [
    "Kecha " + decision, "Кеча " + decision,
    "Вчера Президент Узбекистана подписал указ.",
    "Yesterday the President of Uzbekistan signed a decree.",
  ]) {
    assert.equal(evaluate(text, [{ text, published: "2026-03-03" }]).result.verdict, "UNVERIFIED", text);
    assert.equal(evaluate(text, [{ text, published: today }]).result.verdict, "SUPPORTED", text);
  }
  const forward = "Kecha " + decision;
  assert.equal(evaluate(forward, [{ text: forward, published: "2026-03-02" }], { reference: "2026-03-02" }).result.verdict, "SUPPORTED");
  assert.equal(evaluate(decision, [{ text: decision, published: "2026-03-05" }]).result.verdict, "UNVERIFIED");
  const past = "2026-03-03 " + decision;
  assert.equal(evaluate(past, [{ text: past, published: "2026-03-02" }]).result.verdict, "UNVERIFIED");
  assert.equal(evaluate(past, [{ text: past, published: "2026-03-04" }]).result.verdict, "SUPPORTED");
  for (const prefix of ["2026-02-30", "2026-03-05", "2024-03-01 2025-03-01"]) {
    const text = prefix + " " + decision;
    assert.equal(evaluate(text, [text]).result.verdict, "UNVERIFIED", text);
  }
});

test("the entire eligible page participates in conflict checks, even beyond the model window", () => {
  const padding = "Boʻlim maʼlumotlari. ".repeat(500);
  const page = { text: decision + " " + padding + changed, passages: [decision] };
  assert.equal(evaluate(decision, [page]).result.verdict, "UNVERIFIED");
  assert.equal(evaluate(decision, [{ ...page, text: padding + decision }]).result.verdict, "SUPPORTED");
});

test("origin groups retain publisher, attributed originals and embedded reprints across different excerpts", () => {
  const a = { url: "https://a.example/one", group: "press-a", quote: "The first sentence" };
  const b = { url: "https://b.example/one", group: "press-b", quote: "The second sentence" };
  const size = (...items) => new Set(originGroups(items)).size;
  assert.equal(size(a, b), 2);
  assert.equal(size(a, { ...b, attributedGroups: ["press-a"] }), 1);
  assert.equal(size({ ...a, attributedGroups: ["cbu"] }, { ...b, attributedGroups: ["other", "cbu"] }), 1);
  const words = Array.from({ length: 130 }, (_, i) => "token" + i);
  assert.equal(size({ ...a, pageText: words.slice(35, 55).join(" ") }, { ...b, pageText: words.join(" ") }), 1);
  assert.equal(size({ ...a, pageText: words.slice(0, 70).join(" ") }, { ...b, pageText: words.slice(45).join(" ") }), 1);
  assert.equal(size({ ...a, pageText: words.slice(0, 50).join(" ") }, { ...b, pageText: words.slice(55).join(" ") }), 2);
});
