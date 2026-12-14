import type { GeminiReview, GeminiClaim } from "../gemini-review";
import { deriveClaimLabel, MAX_CLAIM_EVIDENCE, MAX_CORRECTION_LENGTH, readClaimEvidence } from "../claim-evidence.ts";
import type { VerificationResultV5 } from "./contract.ts";
import { coverageLine } from "./coverage.ts";
import { prepareText } from "./text-prep.ts";
import { sufficient, validateProjection } from "./validate-projection.ts";

const notes = {
  uz: {
    statement: "Faqat bayonot tasdiqlandi. Mazmuni tasdiqlanmadi.", unchecked: "Tekshirilmadi",
    failed: "Xizmat vaqtincha ishlamayapti", unknown: "Dalillar yetarli emas", yes: "Manba tasdiqladi",
    no: "Manba rad etdi", amendments: "Hujjatga kiritilgan o‘zgartirishlar tekshirilmadi",
    mixed: "Raqam manbadan biroz farq qiladi", conflict: "Manbalardagi maʼlumotlar bir-biriga zid",
    outdated: "Maʼlumot eskirgan", other: "Tekshiriladigan fakt yoʻq",
  },
  "uz-cyrl": {
    statement: "Фақат баёнот тасдиқланди. Мазмуни тасдиқланмади.", unchecked: "Текширилмади",
    failed: "Хизмат вақтинча ишламаяпти", unknown: "Далиллар етарли эмас", yes: "Манба тасдиқлади",
    no: "Манба рад этди", amendments: "Ҳужжатга киритилган ўзгартиришлар текширилмади",
    mixed: "Рақам манбадан бироз фарқ қилади", conflict: "Манбалардаги маълумотлар бир-бирига зид",
    outdated: "Маълумот эскирган", other: "Текшириладиган факт йўқ",
  },
  ru: {
    statement: "Подтверждено только само заявление. Его содержание не проверено.", unchecked: "Не проверено",
    failed: "Сервис недоступен", unknown: "Недостаточно доказательств", yes: "Источник подтверждает",
    no: "Источник опровергает", amendments: "Поправки к документу не проверены",
    mixed: "Число немного отличается от данных источника", conflict: "Источники противоречат друг другу",
    outdated: "Информация устарела", other: "Нет факта для проверки",
  },
  en: {
    statement: "Only the statement was authenticated. Its content remains unverified.", unchecked: "Not checked",
    failed: "Service unavailable", unknown: "Insufficient evidence", yes: "Supported by the source",
    no: "Refuted by the source", amendments: "Amendments were not checked",
    mixed: "The figure differs slightly from the source", conflict: "The sources disagree",
    outdated: "The information is outdated", other: "No checkable fact",
  },
};

export function projectVerification(v: VerificationResultV5, text: string, locale: keyof typeof notes): GeminiReview {
  const { sources, coverage, headline } = validateProjection(v, text);
  if (!coverage.claimsChecked) {
    const reasons = v.claims.flatMap(c => c.reasons);
    const reason = reasons.includes("deadline") ? "timeout" :
      reasons.some(r => r === "search-rate-limited" || r === "search-quota") ? "search-rate-limited" :
      !coverage.claimsExtracted ? "no-search-results" : "upstream-error";
    return { status: "unavailable", provider: "gemini", reason };
  }
  const language = locale === "uz" && v.input.script === "cyrillic" ? "uz-cyrl" : locale;
  const copy = notes[language];
  const claims = v.claims.map((c): GeminiClaim => {
    const quote = prepareText(c.quote).hiddenChars ? c.displayQuote : c.quote;
    if (c.kind !== "FACTUAL") return { id: c.id, quote, kind: "OPINION", assessment: "NOT_APPLICABLE",
      explanation: copy.other, needsExternalVerification: false, evidence: [], correction: null };

    // Keep whole passages that the shared v4 web, report and Telegram renderers can actually display.
    const passages = c.evidence.filter(e => e.provenance !== "snippet" &&
      readClaimEvidence([{ sourceId: e.sourceId, quote: e.displayQuote }], v.sources));
    const stance = c.verdict === "SUPPORTED" ? "supports" : "refutes";
    const deciding = passages.filter(e => e.stance === stance)
      .sort((a, b) => Number(b.standing === "primary") - Number(a.standing === "primary"));
    const displayed = (deciding.length && c.verdict !== "CONFLICTING" ? deciding : passages).slice(0, MAX_CLAIM_EVIDENCE);
    const statement = c.scope === "statement-made" || !!c.authenticity ||
      c.claimType === "official_statement" || c.claimType === "quote";
    const assessment = statement || !sufficient(c, displayed.filter(e => e.stance === stance), sources)
      ? "UNVERIFIED" : c.verdict === "SUPPORTED" ? "SUPPORTED" : c.verdict === "CONTRADICTED" ? "CONTRADICTED" :
        c.verdict === "PARTIALLY_TRUE" ? "MIXED" : "UNVERIFIED";
    const explanation = c.status === "NOT_CHECKED" ? copy.unchecked : c.status === "UNAVAILABLE" ? copy.failed :
      c.scope === "statement-made" && c.authenticity === "primary" ? copy.statement :
      c.verdict === "CONFLICTING" ? copy.conflict : c.verdict === "OUTDATED" ? copy.outdated :
      assessment === "SUPPORTED" ? copy.yes : assessment === "CONTRADICTED" ? copy.no :
      assessment === "MIXED" ? copy.mixed : copy.unknown;
    // Only reproduce the complete cited row. Numeric fields alone lose units, dates and nominal quantities.
    const data = assessment === "CONTRADICTED" && c.basis === "deterministic" && displayed.find(e =>
      e.sourceId === c.correction?.sourceId && e.kind === "data" && e.displayQuote.length <= MAX_CORRECTION_LENGTH);
    const correction = data ? { text: data.displayQuote, evidence: [{ sourceId: data.sourceId, quote: data.displayQuote }] } : null;
    return { id: c.id, quote, kind: "FACTUAL", assessment,
      explanation: explanation + (c.reasons.includes("as-of-reference-date") && c.asOf ? " (" + c.asOf + ")" : "") +
        (c.reasons.includes("amendments-not-checked") ? ". " + copy.amendments : ""),
      evidence: displayed.map(e => ({ sourceId: e.sourceId, quote: e.displayQuote })), correction,
      needsExternalVerification: assessment === "UNVERIFIED" };
  });
  // v4 recomputes its label from factual claims only. It cannot express a partly verified headline.
  const scope = headline.value === "PARTLY_VERIFIED" ? "partial" : headline.scope;
  return { status: "complete", provider: "gemini", promptVersion: "misinfo-tavily-v4", model: "rufact-v5",
    label: deriveClaimLabel(claims, scope), certainty: "low", agreesWithPrimary: null,
    explanation: coverageLine(coverage, language), warningSigns: [], claims, coverage: scope, externalSourcesChecked: true,
    searchQueries: v.queries.map(q => prepareText(q.text).text),
    sources: v.sources.map(({ id, title, url, displayHost }) => ({ id, title: prepareText(title).text || displayHost, url })) };
}
