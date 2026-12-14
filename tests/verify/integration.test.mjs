import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleCheck } from "../../lib/server/verify/http.ts";
import { invalidCreditLimits, withinCreditBudget } from "../../lib/server/verify/budget.ts";
import { verify } from "../../lib/server/verify/pipeline.ts";
import { createProviders } from "../../lib/server/verify/providers.ts";
import { readVerifyFlags } from "../../lib/verify/flags.ts";
import { timingFor } from "../../lib/verify/timing.ts";
import { checkV5 } from "../../lib/verify/client.ts";
import { projectVerification } from "../../lib/verify/project.ts";
import { applicableRateDate, timeGate } from "../../lib/verify/temporal.ts";
import { originGroups } from "../../lib/verify/independence.ts";
import { supportFailure } from "../../lib/verify/evidence.ts";
import { cbuRate, geminiBody } from "./helpers/providers.mjs";

const text = "Oʻzbekiston Prezidenti yangi farmon imzoladi.";
const url = "https://president.uz/uz/lists/view/101";
const startedAt = Date.parse("2026-12-13T08:00Z");
function fixture(quote = text) {
  const calls = [], rows = new Map();
  const providers = createProviders({tavilyKey:"test", geminiKey:"test", extractSeconds:8,
    fetchImpl:async (target, init)=>{
      calls.push(target);
      assert.equal(init.redirect,"error");
      if(target.endsWith("/search")) return Response.json({results:[{url,title:"Fixture"}]});
      if(target.endsWith("/extract")) return Response.json({results:[{url,raw_content:text}]});
      if(target.startsWith("https://cbu.uz/")) return Response.json([cbuRate({Date:"13.12.2026"})]);
      return Response.json(geminiBody({verdict:"SUPPORTED",citations:[{index:0,quote,stance:"supports"}]}));
    }});
  return {calls,rows,providers, text, startedAt, now:()=>startedAt, id:crypto.randomUUID(), timing:timingFor(60),
    flags:readVerifyFlags({VERIFY_V5_ENABLED:"true"}), signal:new AbortController().signal,spend:async()=>true,
    histories:[],namespace:"fixture",secret:"x".repeat(32),identity:"synthetic",retain:()=>{},
    limit:async()=>({allowed:true,configured:true}),
    store:{get:async key=>rows.get(key)??null,put:async(key,v,ttl,nx)=>{
      if(nx && rows.has(key))return false;
      assert.ok(ttl>0 && ttl<=86400);
      rows.set(key,structuredClone(v));return true;
    },reserve:async()=>true}};
}

test("browser, route, search, page, assessment, projection through injected providers",async()=>{
  const deps=fixture();
  const result=await checkV5(text,"uz",deps.signal,(path,init)=>handleCheck(new Request("https://test.invalid"+path,init),deps));
  assert.equal(result.geminiReview.label,"REAL");
  assert.equal(result.confidence,0);
  assert.equal(deps.calls.length,3);
  assert.equal(result.geminiReview.sources[0].url,url);
});

test("replayed request recovers by private token without spending again",async()=>{
  const d=fixture();
  const post=()=>new Request("https://test.invalid/api/v2/check",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({text,clientRequestId:d.id})});
  const stream=async()=> (await (await handleCheck(post(),d)).text()).trim().split("\n").map(x=>JSON.parse(x));
  const first=await stream();
  d.identity="other-network";
  const replay=await stream();
  assert.equal(first.at(-1).type,"result");
  assert.equal(first[0].checkId,replay[0].checkId);
  assert.equal(first[0].resultToken,replay[0].resultToken);
  assert.equal(d.rows.size,1,"one atomic running record");
  assert.ok(!JSON.stringify([...d.rows.values()]).includes(first[0].resultToken));
  assert.equal(d.calls.length,3);
  const get=token=>handleCheck(new Request(post().url,{headers:{"x-rufact-result-token":token}}),d,first[0].checkId);
  assert.equal((await get("0".repeat(64))).status,404);
  assert.equal((await (await get(first[0].resultToken)).json()).status,"done");
  const wrong=post();wrong.headers.set("origin","https://other.invalid");
  assert.equal((await handleCheck(wrong,d)).status,403);
  assert.equal((await handleCheck(post(),{...d,flags:readVerifyFlags({})})).status,404);
});

test("a lost worker cannot strand an authenticated result in running forever", async () => {
  const d = fixture();
  const path = "https://test.invalid/api/v2/check";
  const response = await handleCheck(new Request(path, { method:"POST", headers:{"content-type":"application/json"},
    body: JSON.stringify({text,clientRequestId:d.id}) }),d);
  const accepted = JSON.parse((await response.text()).split("\n")[0]);
  const row = [...d.rows.values()][0];
  row.status = "running";
  delete row.verification;
  d.now = () => startedAt + 61_000;
  const get = new Request(path+"/"+accepted.checkId, {headers:{"x-rufact-result-token":accepted.resultToken}});
  assert.deepEqual(await (await handleCheck(get,d,accepted.checkId)).json(), {status:"failed"});
});

const rateText = "Oʻzbekiston Markaziy bankining rasmiy kursi 1 USD = 12 172,12 soʻm.";
test("a deterministic check survives disabled paid providers, missing keys and an exhausted internet gate", async () => {
  const d = fixture();
  const gates = [];
  d.limit = async scope => { gates.push(scope); return {allowed:scope==="analyze",configured:true}; };
  d.providers = createProviders({extractSeconds:7, fetchImpl:async target=>{
    assert.ok(target.startsWith("https://cbu.uz/"));
    d.calls.push(target);
    return Response.json([cbuRate({Date:"13.12.2026"})]);
  }});
  const check = async text=>{
    const resp = await handleCheck(new Request("https://test.invalid/api/v2/check",{method:"POST",
      headers:{"content-type":"application/json"},body:JSON.stringify({text,clientRequestId:d.id})}),d);
    assert.equal(resp.status,200);
    return JSON.parse((await resp.text()).trim().split("\n").at(-1)).verification;
  };
  assert.equal((await check(rateText+"\n"+rateText)).headline.value,"SUPPORTED");
  assert.equal((await check(text)).headline.value,"UNAVAILABLE");
  assert.deepEqual(gates,["analyze","analyze"]);
  assert.equal(d.calls.length,1);
});

test("one deferred permission check serves all searches and cannot starve the free route",async()=>{
  const d=fixture();
  let permissions=0;
  const v=await verify({...d,text:text+"\n"+rateText+"\nThe airport was closed.",
    authorizeInternet:async()=>{ permissions++;return {allowed:false,configured:true}; }});
  assert.equal(permissions,1);
  assert.equal(v.claims[1].verdict,"SUPPORTED");
  assert.equal(v.claims[0].reasons[0],"search-rate-limited");
  assert.equal(v.headline.value,"UNVERIFIED");
  assert.equal(d.calls.length,1);
});

test("invalid explicit cost ceilings disable paid work and a reservation includes all configured caps",async()=>{
  for(const value of ["0","-1","1e3","25.4","1001"]) {
    assert.deepEqual(invalidCreditLimits({INTERNET_DAILY_MAX_CREDITS:value}),["INTERNET_DAILY_MAX_CREDITS"]);
  }
  assert.deepEqual(invalidCreditLimits({INTERNET_DAILY_MAX_CREDITS:"20"}),[]);
  const flags=readVerifyFlags({INTERNET_DAILY_MAX_CREDITS:"17",INTERNET_MONTHLY_MAX_CREDITS:"400"});
  const store={reserve:async(keys,args)=>{
    assert.deepEqual(keys,["demo:day:2026-12-13","demo:month:2026-12"]);
    assert.deepEqual(args,[17,172800,400,2764800]);return false;
  }};
  assert.equal(await withinCreditBudget(store,flags,"demo",startedAt),false);
});

test("stream loss permits retrieval and explicit cancellation interrupts a pending provider",async()=>{
  const d=fixture();
  let started;
  const ready=new Promise(resolve=>{ started=resolve; });
  d.providers.search=async(_query,_domains,signal)=>{
    started();
    return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(signal.reason),{once:true}));
  };
  let job;
  d.retain=p=>{job=p;};
  const path="https://test.invalid/api/v2/check";
  const response=await handleCheck(new Request(path,{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({text,clientRequestId:d.id})}),d);
  const reader=response.body.getReader();
  const {checkId,resultToken}=JSON.parse(new TextDecoder().decode((await reader.read()).value));
  await ready;
  await reader.cancel();
  const request=method=>handleCheck(new Request(path+"/"+checkId,{method,headers:{"x-rufact-result-token":resultToken}}),d,checkId);
  assert.equal((await (await request("GET")).json()).status,"running");
  assert.equal((await request("DELETE")).status,202);
  await job;
  const {verification}=await (await request("GET")).json();
  assert.deepEqual(verification.claims[0].reasons,["cancelled"]);
  assert.equal(verification.headline.scope,"partial");
});

test("unread, invented, foreign, missing and failed evidence give no false verification",async()=>{
  const bad=await verify(fixture("Completely different words"));
  assert.equal(bad.headline.value,"UNVERIFIED");
  assert.equal(bad.coverage.quotesRejected,1);
  for(const input of ["AQSH prezidenti farmon imzoladi.","Қозоғистон Президенти фармон имзолади."]){
    const d=fixture(input);
    const v=await verify({...d,text:input});
    assert.equal(v.headline.value,"UNVERIFIED");
    assert.equal(d.calls.length,1);
  }
  const unavailable=await verify({...fixture(),spend:async()=>false});
  assert.equal(unavailable.headline.value,"UNAVAILABLE");
  assert.equal(unavailable.claims[0].verdict,null);
  const empty=fixture();
  empty.providers.search=async()=>[];
  assert.equal((await verify(empty)).claims[0].reasons[0],"no-sources");
});

test("late, cancelled, truncated and incomplete checks cannot get a complete headline",async()=>{
  const d=fixture();
  const late=await verify({...d,now:()=>startedAt+45000});
  assert.equal(late.claims[0].reasons[0],"deadline");
  assert.equal(late.pipeline.deadlineHit,true);
  const cancelled=await verify({...d,signal:AbortSignal.abort()});
  assert.deepEqual(cancelled.claims[0].reasons,["cancelled"]);
  const input=Array(20).fill(text).join("\n");
  const v=await verify({...d,text:input});
  assert.equal(v.claims.length,16);
  assert.equal(v.coverage.claimsOmitted,4);
  assert.equal(v.coverage.claimsChecked,3);
  assert.equal(d.calls.length,3,"identical provider work is shared within the request");
  assert.equal(v.headline.scope,"partial");
  assert.equal(projectVerification(v,input,"en").label,"UNSURE");
  v.headline.value="SUPPORTED";
  assert.throws(()=>projectVerification(v,input,"uz"));
});

test("quoted speech only confirms the statement",async()=>{
  const input="Oʻzbekiston Prezidenti «Maktablar ochiladi» dedi.";
  const d=fixture(input);
  d.providers.read=async()=>[{url,title:"Fixture",text:input,provenance:"page"}];
  const v=await verify({...d,text:input});
  assert.equal(v.claims[0].authenticity,"primary");
  assert.equal(projectVerification(v,input,"uz").label,"UNSURE");
});

test("deterministic exchange rate bypasses search and generation",async()=>{
  const d=fixture();
  const v=await verify({...d,text:"Oʻzbekiston Markaziy bankining rasmiy kursi 1 USD = 12 172,12 soʻm."});
  assert.equal(v.claims[0].basis,"deterministic");
  assert.equal(v.headline.value,"SUPPORTED");
  assert.equal(d.calls.length,1);
  assert.ok(d.calls[0].startsWith("https://cbu.uz/"));
  assert.equal(applicableRateDate("2017-09-03","2017-08-29",new Set()),false);
  assert.equal(applicableRateDate("2017-09-03","2017-08-29",new Set(["2017-08-30","2017-08-31","2017-09-01","2017-09-02","2017-09-03"])),true);
});

test("date of publication alone cannot prove expiry",()=>{
  const old={published:"2020-01-01"};
  assert.equal(timeGate("OUTDATED","2026-01-01",old,true).verdict,"UNVERIFIED");
  assert.equal(timeGate("OUTDATED","2026-01-01",{...old,effectiveFrom:"2020-01-01",replacedOn:"2025-01-01",checkedThrough:"2026-01-01"},true).verdict,"OUTDATED");
});

test("separate URLs do not imply independent evidence or proof of a second assertion",()=>{
  const a={url,group:"one",quote:text};
  const b={url:"https://example.org/a",group:"two",quote:"Different wording",primaryUrl:url};
  assert.equal(new Set(originGroups([a,b])).size,1);
  assert.ok(supportFailure(text+" 📌 Darslar bekor qilindi.",text,"uz"));
  assert.ok(supportFailure("Tarif 15 foiz.","Tarif 50 foiz.","uz"));
});
