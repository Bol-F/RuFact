import type { GeminiReview, GeminiClaim } from "../gemini-review";
import { deriveClaimLabel, safeSourceHref } from "../claim-evidence.ts";
import { VERIFY_CONTRACT_VERSION, MAX_CLAIMS, MAX_SOURCES, type VerificationResultV5 } from "./contract.ts";
import { coverageOf, coverageLine, headlineFor } from "./coverage.ts";
import { prepareText } from "./text-prep.ts";

const notes = {
  uz: ["Faqat bayonot tasdiqlandi. Mazmuni alohida tekshiriladi.", "Tekshirilmadi", "Xizmat vaqtincha ishlamayapti", "Dalillar yetarli emas", "Manba tasdiqladi", "Manba rad etdi", "Hujjatga kiritilgan o‘zgartirishlar tekshirilmadi"],
  ru: ["Подтверждено только само заявление.", "Не проверено", "Сервис недоступен", "Недостаточно доказательств", "Источник подтверждает", "Источник опровергает", "Поправки к документу не проверены"],
  en: ["Only the statement was authenticated. Its content remains unverified.", "Not checked", "Service unavailable", "Insufficient evidence", "Supported by the source", "Refuted by the source", "Amendments were not checked"],
};

export function projectVerification(v: VerificationResultV5, text: string, locale: keyof typeof notes): GeminiReview {
  const invalid = () => { throw new Error("Invalid verification response"); };
  if (v.contract !== VERIFY_CONTRACT_VERSION || !Array.isArray(v.claims) || v.claims.length > MAX_CLAIMS ||
      !Array.isArray(v.sources) || v.sources.length > MAX_SOURCES || v.sources.some(s => !safeSourceHref(s))) invalid();
  const sources = new Map(v.sources.map(s => [s.id, s]));
  if (sources.size !== v.sources.length) invalid();
  const coverage = coverageOf(prepareText(text.trim()), v.claims, v.coverage.claimsOmitted, v.coverage.quotesRejected);
  const headline = headlineFor(v.claims, coverage);
  if (headline.value !== v.headline.value || headline.scope !== v.headline.scope ||
      Object.entries(coverage).some(([key, value]) => v.coverage[key as keyof typeof coverage] !== value)) invalid();
  if (headline.value === "UNAVAILABLE" || !coverage.claimsChecked || !v.claims.length) return {status:"unavailable",provider:"gemini",reason:"upstream-error"};
  const copy = notes[locale];
  const claims = v.claims.map((c): GeminiClaim => {
    if (text.trim().slice(c.span.start, c.span.end) !== c.quote || prepareText(c.quote).text !== c.displayQuote ||
        (c.status === "CHECKED") !== !!c.verdict || !Array.isArray(c.evidence)) invalid();
    const decisive = c.verdict === "SUPPORTED" || c.verdict === "CONTRADICTED";
    if (decisive) {
      const side = c.evidence.filter(e => {
        const s = sources.get(e.sourceId);
        return s && e.standing === s.standing && e.quote.trim() && e.provenance !== "snippet" &&
          e.stance === (c.verdict === "SUPPORTED" ? "supports" : "refutes") &&
          ["primary","official","secondary"].includes(e.standing);
      });
      if (!side.some(e => e.standing === "primary") &&
          (c.claimType !== "event" || new Set(side.map(e => e.group).filter(Boolean)).size < 2)) invalid();
    }
    const statement = c.scope === "statement-made" || !!c.authenticity;
    const assessment = statement ? "UNVERIFIED" : c.verdict === "SUPPORTED" ? "SUPPORTED" :
      c.verdict === "CONTRADICTED" ? "CONTRADICTED" : c.verdict === "PARTIALLY_TRUE" ? "MIXED" : "UNVERIFIED";
    const explanation = copy[c.authenticity === "primary" ? 0 : c.status === "NOT_CHECKED" ? 1 :
      c.status === "UNAVAILABLE" ? 2 : assessment === "SUPPORTED" ? 4 : assessment === "CONTRADICTED" ? 5 : 3];
    return { id:c.id, quote:c.quote, kind:"FACTUAL", assessment,
      explanation: explanation + (c.reasons.includes("amendments-not-checked") ? ". " + copy[6] : ""),
      evidence:c.evidence.map(e => ({ sourceId:e.sourceId,quote:e.displayQuote })), correction:null,
      needsExternalVerification:assessment === "UNVERIFIED" };
  });
  const scope = headline.scope;
  return {status:"complete", provider:"gemini", promptVersion:"misinfo-tavily-v4", model:"rufact-v5",
    label:deriveClaimLabel(claims,scope), certainty:"low", agreesWithPrimary:null,
    explanation:coverageLine(coverage, locale === "uz" && v.input.script === "cyrillic" ? "uz-cyrl" : locale),
    warningSigns:[], claims, coverage:scope, externalSourcesChecked:true,
    searchQueries:v.queries.map(q=>q.text), sources:v.sources.map(({id,title,url})=>({id,title,url})) };
}
