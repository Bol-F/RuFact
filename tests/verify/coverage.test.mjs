import "./helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { coverageOf, headlineFor } from "../../lib/verify/coverage.ts";
import { prepareText } from "../../lib/verify/text-prep.ts";

const fact = { span: {start:0,end:12}, quote:"A was built.", kind:"FACTUAL", status:"CHECKED",
  verdict:"SUPPORTED", scope:"claim", reasons:[] };
const second = { ...fact, span:{start:13,end:25}, quote:"B was built." };
const opinion = { ...second, quote:"I like this.", kind:"OPINION", status:"OPINION", verdict:null };
function summary(claims, omitted = 0, rejected = 0) {
  const prepared = prepareText(claims.map(c=>c.quote).join(" "));
  const coverage = coverageOf(prepared, claims, omitted, rejected);
  return headlineFor(claims, coverage);
}
test("one supported fact cannot lend a positive headline to incomplete or inconclusive checks", () => {
  for (const [status,verdict] of [["NOT_CHECKED",null],["UNAVAILABLE",null],["CHECKED","UNVERIFIED"]]) {
    assert.equal(summary([fact, {...second,status,verdict}]).value, "UNVERIFIED");
  }
  assert.equal(summary([fact],1).value, "UNVERIFIED");
  assert.equal(summary([fact],0,1).value, "UNVERIFIED");
  assert.equal(summary([fact,{...second,scope:"statement-made"}]).value,"UNVERIFIED");
  assert.equal(summary([fact,second]).value,"SUPPORTED");
  assert.equal(summary([{...fact,verdict:"CONTRADICTED"}],1).value,"CONTAINS_FALSE");
});
test("only explicit opinions may be excluded from factual coverage", () => {
  assert.equal(summary([{...opinion,span:fact.span}]).value,"OPINION_ONLY");
  const mixed = summary([fact,opinion]);
  assert.equal(mixed.value,"PARTLY_VERIFIED");
  assert.ok(mixed.reasons.includes("contains-opinions"));
  for (const kind of ["QUESTION","PREDICTION","OTHER"]) {
    assert.equal(summary([fact,{...opinion,kind}]).value,"UNVERIFIED");
  }
  assert.equal(summary([fact,{...opinion,quote:"Price 12.5%."}]).value,"UNVERIFIED");
});
