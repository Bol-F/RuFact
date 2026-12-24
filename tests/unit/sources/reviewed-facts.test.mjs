import "../../helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewedFactsProvider } from "#src/modules/verification/application/evidence/reviewed-facts.ts";
import { askProviders } from "#src/modules/verification/application/evidence/provider.ts";
import { validateHistory } from "#src/modules/sources/domain/facts.ts";
import { assessSource } from "#src/modules/sources/domain/authority.ts";
import { createAliasMatcher } from "#src/modules/sources/domain/registry/index.ts";
import { reviewedDraft, compiled, today } from "../../helpers/reviewed-registry.mjs";

// Test-only values and identities. No production registry changes or network.
const row = {unit:"UZS",value:120,validFrom:"2026-01-01",validTo:"2026-06-30",
  act:{kind:"test",number:"EXAMPLE",signed:"2025-12-01",inForce:"2026-01-01"},
  quote:"Sinov narxi 120 soʻm",sourceUrl:"https://president.uz/fixture",retrievedAt:today,
  publisher:"uz.president",provision:"Synthetic fixture"};
const history = {id:"fixture",jurisdiction:"UZ",topic:"taxes",aliases:["Oʻzbekiston sinov soliq miqdori"],
  reviewedBy:["Fixture A","Fixture B"],checkedThrough:today,expiresAt:"2027-01-01",
  versions:[row,{...row,validFrom:"2026-07-01",validTo:null,value:150,quote:"Sinov narxi 150 soʻm"}]};

const ask=(text,{records=[history],language="uz",now=today,...more}={})=>
  reviewedFactsProvider(records).find({text,language,now:()=>Date.parse(now),...more});
const shown=async(text,options)=>(await ask(text,options)).pages.map(page=>page.content);

test("a reviewed amount is shown with its period: the one in force on the asked day, then the one before it",async()=>{
  const now="Bugun Oʻzbekiston sinov soliq miqdori 120 soʻm.";
  assert.deepEqual(await shown(now),[
    "Sinov narxi 150 soʻm 2026-07-01 dan amal qiladi (oxirgi tekshiruv: "+today+").",
    "Sinov narxi 120 soʻm 2026-01-01 dan 2026-06-30 gacha amal qilgan."]);
  // The name is found in the other script, with an ending and without the special letters' own signs.
  for(const text of ["Ўзбекистон синов солиқ миқдори 120 сўм.","O'zbekiston sinov soliq miqdorini 120 so'm qilib belgiladi."])
    assert.equal((await shown(text)).length,2,text);
  assert.deepEqual(await shown("12.01.2026: Oʻzbekiston sinov soliq miqdori 120 soʻm."),["Sinov narxi 120 soʻm 2026-01-01 dan 2026-06-30 gacha amal qilgan."]);
  assert.equal((await shown("2026-07-01: Oʻzbekiston sinov soliq miqdori 120 soʻm."))[0].includes("150"),true);
  // "In 2026" may mean either amount, so both are shown. A forwarded post speaks of its own day.
  assert.equal((await shown("2026-yilda Oʻzbekiston sinov soliq miqdori 120 soʻm.")).length,2);
  assert.equal((await shown(now,{postedOn:"2026-02-01"})).length,1);
  assert.match((await shown("Oʻzbekiston sinov soliq miqdori 120 soʻm",{language:"ru"}))[1],/Действовало с 2026-01-01 по 2026-06-30/u);
  assert.equal((await shown("Oʻzbekiston sinov soliq miqdori 2000 soʻm."))[0].includes("150"),true,"an amount is not a year");
  // Nothing is known about the time before the record begins.
  assert.equal((await ask("2025-01-01: Oʻzbekiston sinov soliq miqdori 120 soʻm.")).status,"nothing");
});

test("a record says nothing about another subject or country, before its review and after it has run out",()=>{
  const text="Oʻzbekiston sinov soliq miqdori 120 soʻm.";
  assert.equal(ask("Oʻzbekiston aholisi 38 million."),null);
  assert.equal(ask("Rossiya va Oʻzbekiston sinov soliq miqdori 120 soʻm."),null);
  assert.equal(ask(text,{records:[history,{...history,id:"other"}]}),null,"two records about one name decide nothing");
  assert.equal(ask(text,{now:"2027-01-01"}),null,"the review has to be repeated on that day");
  assert.equal(ask(text,{now:"2026-12-01"}),null);
  assert.equal(ask(text,{records:[]}),null);
  assert.equal(reviewedFactsProvider([history]).concerns({text:"Bugun yomgʻir yogʻdi.",language:"uz"}),false);
});

test("a record that is not reviewed properly gives no evidence, even when it is in the list",async()=>{
  const bad=[{...history,reviewedBy:["Test","test"]},{...history,versions:[row,row]},{...history,versions:[{...row,value:130}]},
    {...history,versions:[{...row,publisher:"uz.cbu",sourceUrl:"https://cbu.uz/fixture"}]},
    ...["Narx 120 soʻm emas.","Narx 120 soʻm yoki 150 soʻm.","Narx -120 soʻm."].map(quote=>({...history,versions:[{...row,quote}]}))];
  for(const record of bad){
    assert.throws(()=>validateHistory(record));
    const found=await askProviders([reviewedFactsProvider([record])],{text:"Oʻzbekiston sinov soliq miqdori 120 soʻm.",language:"uz",now:()=>Date.parse(today)});
    assert.deepEqual([found.act,found.failed],[[],["reviewed-fact"]]);
  }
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
