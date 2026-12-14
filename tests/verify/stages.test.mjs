import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { verify } from "../../lib/server/verify/pipeline.ts";
import { createProviders } from "../../lib/server/verify/providers.ts";
import { applySplits, splitOptions } from "../../lib/verify/atomic-claims.ts";
import { relevantPassage, safePrefix } from "../../lib/verify/passages.ts";
import { prepareText } from "../../lib/verify/text-prep.ts";
import { readVerifyFlags } from "../../lib/verify/flags.ts";
import { timingFor } from "../../lib/verify/timing.ts";
import { geminiBody } from "./helpers/providers.mjs";

const startedAt = Date.parse("2026-12-14T08:00:00Z");
const url = "https://president.uz/uz/lists/view/123";
const decree = "Oʻzbekiston Prezidenti yangi farmon imzoladi.";
const clause = "Toshkent shahrida maktablar taʼmirlandi va Samarqandda yangi bogʻlar barpo etildi.";
function job(text, { independent, page, extraction = true } = {}) {
  const calls = [], spending = [];
  const providers = createProviders({ tavilyKey:"fixture", geminiKey:"fixture", extractSeconds:8,
    claimExtraction:extraction, fetchImpl:async (target, init) => {
      const request = JSON.parse(init.body);
      if (target.endsWith("/search")) {
        calls.push("search");
        return Response.json({ results:page ? [{ url, title:"Public notice" }] : [] });
      }
      if (target.endsWith("/extract")) {
        calls.push("read");
        return Response.json({ results:[{ url, raw_content:page }] });
      }
      const data = JSON.parse(request.contents[0].parts[0].text);
      calls.push(data);
      return Response.json(geminiBody(Array.isArray(data) ? { independent } :
        { verdict:"SUPPORTED", citations:[{ index:0, quote:decree, stance:"supports" }] }));
    }});
  return { id:crypto.randomUUID(), text, providers, calls, spending, now:()=>startedAt, startedAt,
    flags:readVerifyFlags({VERIFY_V5_ENABLED:"true"}), timing:timingFor(60), signal:new AbortController().signal,
    spend:async()=>{spending.push("credit");return true;} };
}

test("only code-proposed, lossless clause boundaries may pass through model extraction",async()=>{
  const input = clause.replace("shahrida", "shah\u200brida");
  const d = job(input,{independent:[0]});
  const v = await verify(d);
  assert.equal(v.pipeline.extraction,"llm");
  assert.equal(v.claims.length,2);
  assert.equal(v.claims.map(c=>c.quote).join(" "),input);
  assert.equal(v.coverage.uncoveredLetters,0);
  assert.equal(d.spending.length,2);
  const plan=splitOptions(prepareText(clause));
  for(const invalid of [{independent:[1]}, {independent:[0,0]}, {independent:["0"]},
    {independent:[0],verdict:"SUPPORTED"}, {quote:"Made up."}]) {
    assert.equal(applySplits(plan,invalid),null);
  }
  const invalid = await verify(job(clause,{independent:[99]}));
  assert.equal(invalid.pipeline.extraction,"fallback");
  assert.equal(invalid.claims.length,1);
  assert.equal(invalid.claims[0].quote,clause);
  assert.ok(invalid.pipeline.stages.some(s=>s.stage==="extract" && s.state==="failed"));
});

test("simple claims, attributed quotations, shared conditions and negation skip split proposals", async()=>{
  for(const text of [decree, "«"+clause+"»", "Agar "+clause, "Бугун "+clause,
    "The city did not close its parks and the company opened several new offices.",
    "Если цены на продукты снизятся и новый налог будет отменён."]) {
    const d = job(text);
    await verify(d);
    assert.ok(d.calls.every(c=>typeof c==="string"),text);
  }
  const d = job(clause,{extraction:false});
  assert.equal((await verify(d)).pipeline.extraction,"fallback");
  assert.deepEqual(d.calls,["search"]);
});

test("the model sees a bounded relevant passage, while verification retains the original context",async()=>{
  const page = "Navigation text. ".repeat(560)+decree+" Additional details.".repeat(160);
  const d=job(decree,{page});
  const result=await verify(d);
  const passage=d.calls.at(-1).pages[0].text;
  assert.ok(passage.length<=6000 && page.includes(passage) && passage.includes(decree));
  assert.equal(result.headline.value,"SUPPORTED");
  const rejected=job(decree,{page:decree+" ".repeat(61_000)});
  assert.equal((await verify(rejected)).headline.value,"UNAVAILABLE");
  assert.deepEqual(rejected.calls,["search","read"]);
});

test("passage ranking uses Uzbek script equivalence, preserves original Unicode and never joins spans",()=>{
  const page="😀".repeat(4500)+" Ўзбекистон Президенти янги фармон имзолади. "+"😀".repeat(3500);
  const passage=relevantPassage({displayQuote:decree,language:"uz"},page);
  assert.ok(passage.includes("имзолади") && page.includes(passage) && passage.isWellFormed());
  assert.equal(safePrefix("test🌐",5),"test");
});
