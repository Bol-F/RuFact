import { assessSource } from "./authority.ts";
import type { ClaimResultV5, SourceV5 } from "./contract.ts";
import { cyrillicToLatin1995, normalizeApostrophes } from "./uz-script.ts";
import { applicableRateDate, calendarDate } from "./temporal.ts";

// Deliberately narrow. Conversion offers, multiple amounts and market forecasts stay on the search route.
export function rateRequest(claim: ClaimResultV5, reference: string) {
  if (claim.jurisdiction !== "UZ" || claim.attributedTo !== "uz.cbu" || claim.claimType !== "official_statistic") return null;
  const input = normalizeApostrophes(cyrillicToLatin1995(claim.displayQuote.toLowerCase())).trim();
  const match = /^(?:oʻzbekiston(?: respublikasi)? )?markaziy banki?(?:ning)? (?:(\d{2})\.(\d{2})\.(\d{4}) (?:sanasidagi )?)?rasmiy kursi(?: boʻyicha)?[ :]+1 (usd|dollar|eur|yevro|rub|rubl) *(?:=|—|-) *(\d{1,3}(?: \d{3})+|\d{1,8})(?:[.,](\d{1,2}))? (?:soʻm|uzs)[.]?$/u.exec(input);
  if (!match) return null;
  const date = match[1] ? [match[3], match[2], match[1]].join("-") : reference;
  if (!calendarDate(date) || date > reference) return null;
  const code = /usd|dollar/u.test(match[4]) ? "USD" : /eur|yevro/u.test(match[4]) ? "EUR" : "RUB";
  const amount = Number(match[5].replaceAll(" ", "") + "." + (match[6] ?? "0"));
  if (amount <= 0) return null;
  const step = match[6] ? 10 ** -match[6].length : 10 ** (/0+$/u.exec(match[5])?.[0].length ?? 0);
  return { code, date, explicit: !!match[1], amount, step,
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
  const rate = Number(row.Rate) / Number(row.Nominal);
  if (!applicableRateDate(request.date, actual, closed)) {
    result.status = "CHECKED"; result.verdict = "UNVERIFIED"; result.reasons = ["date-ambiguous"];
    return response;
  }
  const error = Math.abs(rate - request.amount);
  result.status = "CHECKED";
  result.basis = "deterministic";
  result.reasons = request.explicit ? [] : ["as-of-reference-date"];
  if (request.step > 0.01 * rate && error <= request.step / 2) {
    result.verdict = "UNVERIFIED"; result.reasons.push("precision-too-coarse");
  } else if (error <= Math.min(request.step / 2, rate * 0.005)) {
    result.verdict = "SUPPORTED";
  } else if (!request.explicit) {
    result.verdict = "UNVERIFIED"; result.reasons.push("date-ambiguous");
  } else if (error <= rate * 0.01) {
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
