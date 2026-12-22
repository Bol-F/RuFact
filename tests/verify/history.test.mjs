import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { factChanges, validateHistory, compareSnapshot } from "../../lib/verify/facts.ts";
import { assessSource } from "../../lib/verify/authority.ts";
import { createAliasMatcher } from "../../lib/verify/registry/index.ts";
import { reviewedDraft, compiled, today } from "./authority-fixtures.mjs";
import { verify } from "../../lib/server/verify/pipeline.ts";
import { readVerifyFlags } from "../../lib/verify/flags.ts";
import { timingFor } from "../../lib/verify/timing.ts";

// Test-only values and identities. No production registry changes or network.
const row = {unit:"UZS",value:120,validFrom:"2026-01-01",validTo:"2026-06-30",
  act:{kind:"test",number:"EXAMPLE",signed:"2025-12-01",inForce:"2026-01-01"},
  quote:"Sinov narxi 120 soʻm",sourceUrl:"https://president.uz/fixture",retrievedAt:today,
  publisher:"uz.president",provision:"Synthetic fixture"};
const history = {id:"fixture",jurisdiction:"UZ",topic:"taxes",aliases:["Oʻzbekiston sinov soliq miqdori"],
  reviewedBy:["Fixture A","Fixture B"],checkedThrough:today,expiresAt:"2027-01-01",
  versions:[row,{...row,validFrom:"2026-07-01",validTo:null,value:150,quote:"Sinov narxi 150 soʻm"}]};

test("effective periods apply to the specified date, reviewed facts use no provider budget",async()=>{
  const options={id:"fixture",startedAt:Date.parse(today),now:()=>Date.parse(today),signal:new AbortController().signal,
    flags:readVerifyFlags({}),timing:timingFor(60),histories:[history],spend:async()=>assert.fail(),providers:{}};
  const first=await verify({...options,text:"2026-01-31: Oʻzbekiston sinov soliq miqdori = 120 UZS"});
  assert.equal(first.claims[0].route,"facts");
  assert.equal(first.headline.value,"SUPPORTED");
  const later=await verify({...options,text:"2026-07-01: Oʻzbekiston sinov soliq miqdori = 120 UZS"});
  assert.equal(later.headline.value,"CONTAINS_FALSE");
  assert.equal(later.claims[0].correction.source,"150");
  assert.equal(factChanges(history,"2026-02-01").length,1);
  assert.equal(compareSnapshot(later.claims[0],[history],"2027-01-01"),null);
  assert.throws(()=>validateHistory({...history,reviewedBy:["Test","test"]}));
  assert.throws(()=>validateHistory({...history,versions:[row,row]}));
  assert.throws(()=>validateHistory({...history,versions:[{...row,value:130}]}));
});

test("a lex.uz provision needs the fact review and a current review of lex.uz itself",()=>{
  const lexRow=(row)=>({...row,publisher:"uz.lex",sourceUrl:"https://lex.uz/uz/docs/-123?ONDATE=01.01.2026"});
  const lex={...history,topic:"labor_employment",versions:history.versions.map(lexRow)};
  const reviewed=compiled(reviewedDraft("uz.lex"));
  assert.doesNotThrow(()=>validateHistory(lex,reviewed));
  const draft=reviewedDraft("uz.lex");
  draft.raw.review={status:"unreviewed",reviewers:[]};
  const late=reviewedDraft("uz.lex");
  Object.assign(late.raw.review,{reviewed_at:"2026-12-17",expires_at:"2027-06-01"});
  for(const entries of [undefined,[],compiled(draft),compiled(late),compiled(reviewedDraft("uz.ssv"))])
    assert.throws(()=>validateHistory(lex,entries),/unreviewed publisher/u);
  // The review runs to 2027-01-01, exclusive.
  assert.throws(()=>validateHistory({...lex,checkedThrough:"2027-01-01",expiresAt:"2027-06-01"},reviewed),/unreviewed publisher/u);
  assert.throws(()=>validateHistory({...lex,reviewedBy:["Fixture A"]},reviewed),/Incomplete fact review/u);
  for(const change of [{sourceUrl:"https://lex.uz/uz/search/nat"},{sourceUrl:"https://lex.uz.evil.example/uz/docs/-123"},
    {publisher:"uz.president"},{sourceUrl:"https://president.uz/fixture"}])
    assert.throws(()=>validateHistory({...lex,versions:lex.versions.map(row=>({...row,...change}))},
      compiled(reviewedDraft("uz.lex"),reviewedDraft("uz.president"))),/unreviewed publisher/u);
  // A machine-read lex.uz page stays context, however the archive was reviewed.
  assert.equal(assessSource(lex.versions[0].sourceUrl,{claimType:"official_decision",topic:"labor_employment",
    jurisdiction:"UZ",attributedTo:null,referenceDate:today},{entries:reviewed}).standing,"context");
});

test("reviewed personal names retain dated office and never grant authority to an alias",()=>{
  const [entry]=compiled(reviewedDraft());
  const proof="https://"+entry.channels.find(c=>c.host && c.verification==="linked-from-official").value+"/appointment";
  const person={id:"fixture",names:{en:["Example Person"]},officialAccounts:[],
    review:{...entry.review,evidence:[{url:proof,retrievedAt:"2026-12-14",note:"Test"}]},
    positions:[{body:entry.id,role:"Test",from:"2025-01-01",to:"2026-11-30",act:proof}]};
  const match=createAliasMatcher([entry]);
  const names=asOf=>match("Example Person",{people:[person],reviewDate:today,asOf});
  assert.equal(names("2026-01-02")[0]?.relation,"person");
  assert.equal(names(today)[0]?.relation,"former");
  assert.equal(names(today)[0]?.resolvesAttribution,false);
  assert.equal(names("2020-01-01").length,0);
});
