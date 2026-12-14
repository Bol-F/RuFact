import { assessSource } from "./authority.ts";
import { claimDay } from "./claim-day.ts";
import type { ClaimResultV5, SourceV5 } from "./contract.ts";
import { cyrillicToLatin1995, normalizeApostrophes } from "./uz-script.ts";
import { applicableRateDate, calendarDate } from "./temporal.ts";

// Complete rate expressions only. @ stands for a calendar day validated and removed by code.
const UZ_BANK = /^(?:oʻzbekiston(?: respublikasi)? )?markaziy banki?(?:ning)?(?: @(?: sanasidagi| uchun)?)? rasmiy (?:valyuta )?kursi(?: boʻyicha)?$/u;
const RU_BANK = /^(?:официальный курс )?(?:цб|центробанка?|центрального банка|центральный банк) (?:узбекистана|республики узбекистан|руз)(?: на @(?: года| г\.)?)?$/u;
const EN_BANK = /^(?:official (?:exchange )?rate (?:of|from) (?:the )?)?(?:central bank of (?:the republic of )?uzbekistan|cbu)(?: official (?:exchange )?rate)?(?: (?:on|for|as of) @)?$/u;
const EQUALITY = /^([^:=]+?)(?:: ?| )1 ([\p{L}]+(?: [\p{L}]+)?) *(?:=|—|–| - ) *([\d ,.]+) (?:soʻm|uzs|сўм|сум|сумов)\.?$/u;
const AMOUNT = /^(?:(\d{1,8}|\d{1,3}(?: \d{3}){1,2})(?:[.,](\d{1,2}))?|(\d{1,3}(?:,\d{3}){1,2})\.(\d{1,2})|(\d{1,3}(?:\.\d{3}){1,2}),(\d{1,2}))$/u;

function currencyCode(name: string) {
  if (/^(?:usd|(?:aqsh )?dollari?|us dollar|доллар(?: сша)?|(?:ақш )?доллари)$/u.test(name)) return "USD";
  if (/^(?:eur|yevro|evro|euro|евро)$/u.test(name)) return "EUR";
  if (/^(?:rub|(?:rossiya )?rubli?|rou?ble|рубль|российский рубль|россия рубли)$/u.test(name)) return "RUB";
  return null;
}

// Conversion offers, multiple amounts, negations and market forecasts stay on the search route.
export function rateRequest(claim: ClaimResultV5, reference: string) {
  if (claim.jurisdiction !== "UZ" || claim.attributedTo !== "uz.cbu" || claim.claimType !== "official_statistic" ||
      claim.topic !== "exchange_rates" || claim.kind !== "FACTUAL" || !calendarDate(reference)) return null;
  const text = claim.displayQuote;
  const { span, asOf, ambiguous } = claimDay(text);
  if (ambiguous || text.includes("@") || asOf && asOf > reference) return null;
  const date = asOf ?? reference;
  const expression = span ? text.slice(0, span[0]) + "@" + text.slice(span[1]) : text;
  const input = normalizeApostrophes(expression.toLowerCase()).trim().replace(/\s+/gu, " ");
  const match = EQUALITY.exec(input);
  if (!match) return null;
  const bank = match[1].trim();
  if (!UZ_BANK.test(cyrillicToLatin1995(bank)) && !RU_BANK.test(bank) && !EN_BANK.test(bank)) return null;
  const code = currencyCode(match[2]);
  const number = AMOUNT.exec(match[3]);
  if (!code || !number) return null;
  const whole = (number[1] ?? number[3] ?? number[5]).replace(/[ ,.]/gu, "");
  const decimals = number[2] ?? number[4] ?? number[6];
  const amount = Number(whole + "." + (decimals ?? "0"));
  if (amount <= 0 || whole.length > 8) return null;
  const step = decimals ? 10 ** -decimals.length : 10 ** (/0+$/u.exec(whole)?.[0].length ?? 0);
  return { code, date, explicit: !!span, amount, step,
    url: "https://cbu.uz/uz/arkhiv-kursov-valyut/json/" + code + "/" + date + "/" };
}

export function checkRate(
  claim: ClaimResultV5, request: NonNullable<ReturnType<typeof rateRequest>>, body: unknown, today: string,
  closed: ReadonlySet<string> = new Set(),
): { result: ClaimResultV5; sources: SourceV5[]; rejected: number } {
  const result: ClaimResultV5 = { ...claim, route: "cbu", asOf: request.date, status: "UNAVAILABLE",
    verdict: null, reasons: ["rates-invalid-response"], basis: null, evidence: [], correction: null };
  const sources: SourceV5[] = [];
  const response = { result, sources, rejected: 0 };
  const authority = assessSource(request.url, { ...result, referenceDate: today, claimDate: request.date }, { provenance: "api" });
  if (authority.standing !== "primary" || !Array.isArray(body) || body.length !== 1) return response;
  const row = body[0];
  if (!row || row.Ccy !== request.code || typeof row.Rate !== "string" || !/^\d{1,10}(?:\.\d{1,6})?$/u.test(row.Rate) ||
      typeof row.Nominal !== "string" || !/^[1-9]\d{0,5}$/u.test(row.Nominal) || Number(row.Rate) <= 0 ||
      typeof row.Date !== "string" || !/^\d\d\.\d\d\.\d{4}$/u.test(row.Date)) return response;
  const actual = row.Date.split(".").reverse().join("-");
  if (!calendarDate(actual) || actual > request.date || !calendarDate(today) || request.date > today) return response;
  const rate = Number(row.Rate) / Number(row.Nominal);
  if (!applicableRateDate(request.date, actual, closed)) {
    result.status = "CHECKED"; result.verdict = "UNVERIFIED"; result.reasons = ["date-ambiguous"];
    return response;
  }
  // Compare exact millionths per nominal lot. Floating subtraction can cross a half-step boundary.
  const [whole, fraction = ""] = row.Rate.split(".");
  const official = BigInt(whole + fraction.padEnd(6, "0"));
  const perLot = (value: number) => BigInt(Math.round(value * 1e6)) * BigInt(row.Nominal);
  const amount = perLot(request.amount);
  const step = perLot(request.step);
  const error = official > amount ? official - amount : amount - official;
  result.status = "CHECKED";
  result.basis = "deterministic";
  result.reasons = request.explicit ? [] : ["as-of-reference-date"];
  const withinHalfStep = error * BigInt(2) <= step;
  if (step * BigInt(100) > official && withinHalfStep) {
    result.verdict = "UNVERIFIED"; result.reasons.push("precision-too-coarse");
  } else if (withinHalfStep && error * BigInt(200) <= official) {
    result.verdict = "SUPPORTED";
  } else if (!request.explicit) {
    result.verdict = "UNVERIFIED"; result.reasons.push("date-ambiguous");
  } else if (error * BigInt(100) <= official) {
    result.verdict = "PARTIALLY_TRUE"; result.reasons.push("number-slightly-off");
  } else {
    result.verdict = "CONTRADICTED";
  }
  const id = claim.id + "-rate";
  const quote = row.Nominal + " " + request.code + " = " + row.Rate + " UZS (" + actual + ")";
  sources.push({ id, url: request.url, title: "Markaziy bank", displayHost: "cbu.uz", origin: "cbu",
    registryId: authority.registryId, group: authority.group, standing: "primary", publishedDate: actual, dateOrigin: "provider" });
  const refutes = result.verdict === "CONTRADICTED" || result.verdict === "PARTIALLY_TRUE";
  result.evidence.push({ sourceId: id, kind: "data", quote, displayQuote: quote, displayNotes: [],
    stance: refutes ? "refutes" : result.verdict === "SUPPORTED" ? "supports" : "context",
    provenance: "api", standing: "primary", group: authority.group, mismatch: refutes ? "number" : null });
  if (refutes) result.correction = { kind: "number", claimed: String(request.amount), source: String(rate),
    sourceId: id, asOf: actual };
  return response;
}
