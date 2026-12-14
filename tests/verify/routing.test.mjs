import "./helpers/no-network.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareText } from "../../lib/verify/text-prep.ts";
import { claimSpans, selectClaims } from "../../lib/verify/claims.ts";
import { claimDay } from "../../lib/verify/claim-day.ts";
import { checkRate, rateRequest } from "../../lib/verify/cbu.ts";
import { compareSnapshot, validateHistory } from "../../lib/verify/facts.ts";
import { coverageOf, headlineFor } from "../../lib/verify/coverage.ts";

const today = "2026-12-13";
const budget = { maxClaims: 3, maxCreditsPerCheck: 5 };
const select = text => selectClaims(prepareText(text), today, budget);
const first = text => select(text).claims[0];

test("an explicit jurisdiction takes precedence over language and mixed locations do not imply Uzbek authority", () => {
  for (const [input, jurisdiction] of [
    ["Russia and Uzbekistan announced changes.", "UNKNOWN"],
    ["Россия ва Ўзбекистон ҳамкорлик қилмоқда.", "UNKNOWN"],
    ["Президент Узбекистана и России объявил указ.", "UNKNOWN"],
    ["President of Uzbekistan and Russia announced a decree.", "UNKNOWN"],
    ["Rossiya va O‘zbekiston prezidentlari qaror chiqarishdi.", "UNKNOWN"],
    ["В России повысили выплаты.", "RU"],
    ["Maktablar ochildi.", "UNKNOWN"],
    ["Ўзбекистонда нархлар ошди.", "UZ"],
    ["Central Bank of Russia official rate: 1 USD = 12500 UZS.", "RU"],
    ["Қозоғистон Марказий банкининг расмий курси: 1 доллар = 12 000 сўм.", "KZ"],
  ]) {
    const claim = first(input);
    assert.equal(claim.jurisdiction, jurisdiction, input);
    assert.equal(claim.attributedTo, null, input);
    assert.equal(rateRequest(claim, today), null, input);
  }
});

test("reporting a decision is a statement, and speech and quotations cannot be split into factual clauses", () => {
  for (const text of [
    "Ўзбекистон Президенти фармон ҳақида хабар берди.",
    "Oʻzbekiston Prezidenti farmon haqida maʼlum qildi.",
    "The President of Uzbekistan said a decree had been signed.",
    "Президент Узбекистана сообщил об указе.",
  ]) {
    assert.equal(first(text).claimType, "official_statement", text);
  }
  for (const text of [
    "President said schools opened and taxes increased.",
    "Officials said «Schools opened and taxes increased».",
    "If schools opened and taxes increased, would enrollment drop?",
    "Bugun maktablar ochildi va banklar yopildi.",
    "Schools opened and they closed.",
    "Maktablar va banklar yopildi.",
    "Maktablar ochildi va narxlar oshdi degan xabar yolg‘on.",
    "Media denied schools opened and taxes increased.",
  ]) assert.equal(select(text).claims.length, 1, text);
});

test("safe clause boundaries preserve exact original spans across scripts and cleaned strings", () => {
  for (const input of [
    "Maktablar ochildi va banklar yopildi.",
    "Мактаблар очилди ва банклар ёпилди.",
    "Игр\u200Bы завершились и школы открылись.",
    "Schools opened and taxes increased.",
    "Maktablar ochildi and taxes increased.",
  ]) {
    const prepared = prepareText(input);
    const spans = claimSpans(prepared);
    assert.equal(spans.length, 2, input);
    const {claims} = selectClaims(prepared, today, budget, spans);
    assert.equal(claims.map(c => c.quote).join(" "), input);
    assert.equal(claims.map(c => c.displayQuote).join(" "), prepared.text);
    for (const c of claims) assert.equal(input.slice(c.span.start, c.span.end), c.quote);
    assert.equal(selectClaims(prepared, today, budget, [{start:0, end:prepared.text.length}]).claims.length, 1);
  }
});

test("explicit opinions and meta-questions spend no claim slots and never hide the rest of the sentence", () => {
  const input = "Бу ростми? Menimcha, bu yaxshi. Is this true? Это хорошо. Schools opened.";
  const {claims, selected} = select(input);
  assert.deepEqual(claims.map(c => c.kind), ["QUESTION","OPINION","QUESTION","OPINION","FACTUAL"]);
  assert.deepEqual(selected.map(c => c.quote), ["Schools opened."]);
  assert.ok(claims.slice(0, 4).every(c => c.status === "OPINION" && c.route === "none" && c.verdict === null));
  for (const text of [
    "I think schools closed.", "Menimcha, soliq 20 foizga oshdi.", "Это правда, что школы закроются?",
  ]) assert.equal(first(text).kind, "FACTUAL", text);
  const coverage = coverageOf(prepareText(input), claims);
  assert.equal(coverage.claimsChecked, 0);
  assert.equal(coverage.claimsExtracted, 1);
  assert.notEqual(headlineFor(claims, coverage).value, "SUPPORTED");
});

test("one valid calendar day is required and ambiguous days cannot be interpreted as current", () => {
  for (const text of [
    "2026-12-12", "12.12.2026", "2026-yil 12-dekabrdagi", "2026 йил 12 декабрдаги",
    "12 декабря 2026 года", "December 12, 2026", "12 December 2026",
  ]) assert.equal(claimDay(text).asOf, "2026-12-12", text);
  for (const text of [
    "2026-02-29", "31.11.2026", "03/04/2026", "2026-04-31", "30 февраля 2026",
    "February 29, 2025", "12 декабря", "12-dekabr", "2026 йил 31 февралдаги", "31-fevral 2024",
    "in 2026", "за 2026 год",
    "2026-12-12 and 2026-12-13", "2026-12-12 ва 13.12.2026", "bugun 2026-12-12",
  ]) {
    assert.equal(claimDay(text).asOf, null, text);
    assert.equal(claimDay(text).ambiguous, true, text);
  }
});

const usd = "Oʻzbekiston Markaziy bankining 12.12.2026 rasmiy kursi: 1 USD = 12 172,12 soʻm.";
const rate = { Date:"12.12.2026", Ccy:"USD", Rate:"12172.12", Nominal:"1" };
const assess = (text, body = rate) => {
  const claim = first(text);
  const request = rateRequest(claim, today);
  assert.ok(request, text);
  return checkRate(claim, request, [body], today).result;
};

test("only scoped, complete rate statements produce fixed CBU archive requests across scripts", () => {
  for (const [text, code] of [
    [usd, "USD"],
    ["O‘zbekiston Markaziy bankining 2026-yil 12-dekabrdagi rasmiy kursi: 1 AQSH dollari = 12 172,12 so'm.", "USD"],
    ["Ўзбекистон Марказий банкининг 2026 йил 12 декабрдаги расмий курси: 1 евро = 12 172,12 сўм.", "EUR"],
    ["Ўзбекистон Марказий банкининг 12.12.2026 расмий курси: 1 Россия рубли = 12 172,12 сўм.", "RUB"],
    ["Официальный курс Центрального банка Узбекистана на 12.12.2026: 1 USD = 12 172,12 сумов.", "USD"],
    ["ЦБ Узбекистана на 12 декабря 2026 года: 1 доллар США — 12 172,12 сумов.", "USD"],
    ["Official rate of the Central Bank of Uzbekistan on 2026-12-12: 1 USD = 12,172.12 UZS.", "USD"],
    ["Central Bank of Uzbekistan official rate on December 12, 2026: 1 EUR = 12172.12 UZS.", "EUR"],
  ]) {
    const request = rateRequest(first(text), today);
    assert.equal(request?.url, "https://cbu.uz/uz/arkhiv-kursov-valyut/json/" + code + "/2026-12-12/", text);
    assert.equal(request.amount, 12172.12);
    assert.equal(request.step, 0.01);
    assert.equal(assess(text, {...rate, Ccy:code}).verdict, "SUPPORTED");
  }
  for (const text of [
    usd.replace("12.12.2026", "12.12.2027"), usd.replace("12.12.2026", "31.02.2026"),
    usd.replace("12.12.2026", "12/11/2026"), usd.replace("12.12.2026", "12-dekabr"),
    usd.replace("12.12.2026", "@"), usd.replace("1 USD", "100 USD"),
    usd.replace("12 172,12", "12,172"), usd.replace("USD", "CAD"),
    usd.replace("soʻm.", "soʻm emas."), usd.replace("soʻm.", "soʻmga oshdi."),
    usd.replace("= ", "= -"), usd.replace("1 USD", "1 USD yoki 1 EUR"),
    "Markaziy bankning rasmiy kursi: 1 dollar = 12 172,12 soʻm.",
    "Central Bank of Russia official rate: 1 USD = 12172.12 UZS.",
  ]) assert.equal(rateRequest(first(text), today), null, text);
});

test("rate precision uses exact nominal lots and distinguishes invalid responses, missing dates and coarse values", () => {
  const noDay = usd.replace("12.12.2026 ", "");
  assert.equal(assess(usd, {...rate, Rate:"1217212.50", Nominal:"100"}).verdict, "SUPPORTED");
  assert.equal(assess(usd, {...rate, Rate:"1217212.51", Nominal:"100"}).verdict, "PARTIALLY_TRUE");
  assert.equal(assess(usd.replace("12 172,12","12 000")).verdict, "UNVERIFIED");
  assert.equal(assess(usd.replace("12 172,12","12 800")).verdict, "CONTRADICTED");
  assert.equal(assess(noDay, {...rate, Date:"13.12.2026", Rate:"16000"}).verdict, "UNVERIFIED");
  assert.equal(assess(noDay).verdict, "UNVERIFIED");
  for (const update of [{Date:"31.02.2026"},{Date:"13.12.2026"},{Nominal:"0"},{Rate:"-1"},{Ccy:"EUR"}]) {
    const result = assess(usd, {...rate, ...update});
    assert.equal(result.status, "UNAVAILABLE");
    assert.equal(result.verdict, null);
  }
});

// Entirely synthetic history, no registry or source approvals.
const version = { unit:"UZS", value:120, validFrom:"2026-01-01", validTo:"2026-06-30",
  act:{kind:"test", number:"EXAMPLE", signed:"2025-12-01", inForce:"2026-01-01"},
  quote:"Sinov narxi 120 soʻm", sourceUrl:"https://president.uz/fixture", retrievedAt:today,
  publisher:"uz.president", provision:"Fixture" };
const history = { id:"fixture", jurisdiction:"UZ", topic:"taxes", aliases:["Oʻzbekiston sinov soliq miqdori"],
  reviewedBy:["Fixture A","Fixture B"], checkedThrough:today, expiresAt:"2027-01-01",
  versions:[version, {...version, validFrom:"2026-07-01", validTo:null, value:150, quote:"Sinov narxi 150 soʻm"}] };

test("only a superseded reviewed value presented as current is outdated, with both provisions attached", () => {
  const claim = "O'zbekiston sinov soliq miqdori = 120 so'm.";
  const lookup = (input, source = history) => compareSnapshot(first(input), [source], today);
  for (const prefix of ["Bugun", "Ҳозир", "Today", "Сейчас"]) {
    const current = lookup(prefix + ": " + claim);
    assert.equal(current.result.verdict, "OUTDATED", prefix);
    assert.equal(current.sources.length, 2);
    assert.equal(current.result.correction.source, "150");
    assert.deepEqual(current.result.evidence.map(e => e.stance), ["refutes", "context"]);
  }
  assert.equal(lookup(claim).result.verdict, "UNVERIFIED");
  assert.equal(lookup("12.01.2026: " + claim).result.verdict, "SUPPORTED");
  assert.equal(lookup("2026-07-01: " + claim).result.verdict, "CONTRADICTED");
  assert.equal(lookup("2026-02-30: " + claim), null);
  assert.equal(lookup("Bugun: " + claim, {...history, checkedThrough:"2026-12-14"}), null);
  assert.equal(lookup("Bugun: " + claim, {...history, versions:history.versions.slice(1)}).result.verdict, "CONTRADICTED");
  for (const quote of ["Narx 120 soʻm emas.", "Narx 120 soʻm yoki 150 soʻm.", "Narx -120 soʻm."]) {
    assert.throws(() => validateHistory({...history, versions:[{...version, quote}]}), /unambiguous/);
  }
  assert.throws(() => validateHistory({...history, versions:[
    {...version, publisher:"uz.cbu", sourceUrl:"https://cbu.uz/fixture"},
  ]}), /unreviewed publisher/);
});
