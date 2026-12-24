import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";

import { hasUncheckedWords, layoutProofText } from "#src/modules/verification/ui/view-model/proof-text.ts";
import { quoteLink, sourceDomain } from "#src/modules/verification/ui/view-model/source-link.ts";

const join = layout => layout.segments.map(segment => segment.text).join("");

test("claims are marked where they stand and the text is kept whole", () => {
  const text = "Tashkent is a large city. Samarkand is the capital of Uzbekistan.";
  const layout = layoutProofText(text, [
    { id: "claim-2", quote: "Samarkand is the capital of Uzbekistan." },
    { id: "claim-1", quote: "Tashkent is a large city." },
  ]);
  assert.equal(join(layout), text);
  assert.deepEqual(layout.segments.map(segment => segment.type === "claim" ? segment.claimId : "text"), ["claim-1", "text", "claim-2"]);
  assert.equal(layout.segments[1].text, " ");
  assert.equal(hasUncheckedWords(layout.segments[1]), false);
  assert.deepEqual([...layout.located].sort(), ["claim-1", "claim-2"]);
});

test("text outside every claim is reported as unchecked words", () => {
  const layout = layoutProofText("Intro words. Samarkand is a city. Outro.", [{ id: "claim-1", quote: "Samarkand is a city." }]);
  assert.equal(join(layout), "Intro words. Samarkand is a city. Outro.");
  assert.equal(hasUncheckedWords(layout.segments[0]), true);
  assert.equal(hasUncheckedWords(layout.segments[2]), true);
});

test("a quote that differs only in whitespace or line breaks is still placed", () => {
  const text = "Samarkand is\nthe capital   of Uzbekistan.";
  const layout = layoutProofText(text, [{ id: "claim-1", quote: "Samarkand is the capital of Uzbekistan." }]);
  assert.equal(join(layout), text);
  assert.equal(layout.segments[0].type, "claim");
  assert.equal(layout.segments[0].text, text);
});

test("a quote in a different Unicode normal form is placed", () => {
  const composed = "Oʻzbekiston poytaxti — Toshkent. Ҳа, бу тўғри.";
  const decomposed = composed.normalize("NFD");
  const layout = layoutProofText(decomposed, [{ id: "claim-1", quote: "Ҳа, бу тўғри." }]);
  assert.equal(join(layout), decomposed);
  assert.ok(layout.located.has("claim-1"));
});

test("regular expression characters in a quote are matched literally", () => {
  const text = "Inflation was 2.5% (in 2023) [est.] — up from 1*2?";
  const layout = layoutProofText(text, [{ id: "claim-1", quote: "Inflation  was 2.5% (in 2023) [est.]" }]);
  assert.ok(layout.located.has("claim-1"));
  assert.equal(layout.segments[0].text, "Inflation was 2.5% (in 2023) [est.]");
});

test("a repeated sentence gives each claim its own occurrence", () => {
  const text = "It rained. It rained.";
  const layout = layoutProofText(text, [{ id: "a", quote: "It rained." }, { id: "b", quote: "It rained." }]);
  const claims = layout.segments.filter(segment => segment.type === "claim");
  assert.deepEqual(claims.map(segment => [segment.claimId, segment.start]), [["a", 0], ["b", 11]]);
});

test("overlapping and missing claims are left unmarked instead of corrupting the text", () => {
  const text = "Samarkand is the capital of Uzbekistan.";
  const layout = layoutProofText(text, [
    { id: "whole", quote: "Samarkand is the capital of Uzbekistan." },
    { id: "part", quote: "the capital" },
    { id: "absent", quote: "Bukhara is old." },
    { id: "blank", quote: "   " },
  ]);
  assert.equal(join(layout), text);
  assert.deepEqual([...layout.located], ["whole"]);
});

test("an empty text or no claims gives one plain run", () => {
  assert.deepEqual(layoutProofText("", []).segments, []);
  assert.deepEqual(layoutProofText("Plain.", []).segments, [{ type: "text", text: "Plain.", start: 0 }]);
});

test("source domains drop www and refuse unsafe URLs", () => {
  assert.equal(sourceDomain({ id: "s", title: "t", url: "https://www.lex.uz/docs/1" }), "lex.uz");
  assert.equal(sourceDomain({ id: "s", title: "t", url: "http://lex.uz/docs/1" }), null);
  assert.equal(sourceDomain({ id: "s", title: "t", url: "https://user:pw@lex.uz/" }), null);
  assert.equal(sourceDomain({ id: "s", title: "t", url: "javascript:alert(1)" }), null);
});

test("quote links carry an escaped text fragment", () => {
  const source = { id: "s", title: "t", url: "https://constitution.gov.uz/en" };
  assert.equal(quoteLink(source, "The capital is Tashkent-city, really & truly."),
    "https://constitution.gov.uz/en#:~:text=The%20capital%20is%20Tashkent%2Dcity%2C%20really%20%26%20truly.");
  const long = "The capital of the Republic of Uzbekistan is the city of Tashkent.";
  assert.equal(quoteLink(source, long),
    "https://constitution.gov.uz/en#:~:text=The%20capital%20of%20the,the%20city%20of%20Tashkent.");
  assert.equal(quoteLink({ ...source, url: "https://a.uz/p#part" }, "Short quote here"), "https://a.uz/p#part:~:text=Short%20quote%20here");
  assert.equal(quoteLink({ ...source, url: "https://a.uz/p#" }, "Short quote"), "https://a.uz/p#:~:text=Short%20quote");
  assert.equal(quoteLink({ ...source, url: "http://a.uz/p" }, "Short quote"), null);
});

test("the more serious claim keeps a shared passage, and a longer quote is not blocked by a nested one", () => {
  const text = "Samarkand is the capital of Uzbekistan and it is old.";
  const layout = layoutProofText(text, [
    { id: "part", quote: "the capital of Uzbekistan", assessment: "SUPPORTED" },
    { id: "whole", quote: "Samarkand is the capital of Uzbekistan", assessment: "CONTRADICTED" },
  ]);
  assert.equal(join(layout), text);
  assert.deepEqual([...layout.located], ["whole"]);
  const nested = layoutProofText(text, [
    { id: "part", quote: "the capital", assessment: "SUPPORTED" },
    { id: "whole", quote: "Samarkand is the capital of Uzbekistan", assessment: "SUPPORTED" },
  ]);
  assert.deepEqual([...nested.located], ["whole"]);
});

test("words of a claim that could not be marked are not reported as unchecked", () => {
  const text = "Tashkent is big. Tashkent is old.";
  const layout = layoutProofText(text, [
    { id: "a", quote: "Tashkent is big. Tashkent", assessment: "CONTRADICTED" },
    { id: "b", quote: "Tashkent is old.", assessment: "SUPPORTED" },
  ]);
  assert.equal(join(layout), text);
  assert.deepEqual([...layout.located], ["a"]);
  const unchecked = layout.segments.filter(hasUncheckedWords).map(segment => segment.text);
  assert.deepEqual(unchecked, []);
});

test("a link to a page that already has a text directive adds to it", () => {
  const source = { id: "s", title: "T", url: "https://example.org/a#:~:text=old" };
  assert.equal(quoteLink(source, "new words"), "https://example.org/a#:~:text=old&text=new%20words");
});
