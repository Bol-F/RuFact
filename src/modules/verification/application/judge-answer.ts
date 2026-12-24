// Reads the judge's answer and keeps only what the sources and the rules bear out. What fails is refused or becomes
// "not confirmed": the model's own word is never enough for a verdict.
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { LanguagePack } from "#src/modules/language/domain/rules/index.ts";
import { OTHER_EVENT, summarizeValidatedClaims, type GeminiAssessmentComplete, type TavilyEvidence } from "../domain/assessment.ts";
import { deriveClaimLabel, MAX_CORRECTION_LENGTH, readClaimEvidence } from "../domain/claim-evidence.ts";
import { claimReach, isShortClauseInput, isSingleShortStatement, restoreClaimQuote } from "../domain/claim-text.ts";
import { combineStatement, describesOtherEvent, EVENT_FIELDS, withProblem, type ClaimDetail, type Judged, type ClaimProblem, type EventComparison, type StatementMade } from "../domain/finding.ts";
import { GEMINI_PROMPT_VERSION } from "../domain/models.ts";
import type { GeminiClaim, GeminiClaimAssessment, GeminiClaimKind, GeminiReviewCertainty, GeminiReviewLabel } from "../domain/source-review.ts";
import { validateClaim } from "./claim-validator.ts";
import { MAX_CLAIM_EXPLANATION_LENGTH, MAX_CLAIM_QUOTE_LENGTH, MAX_CLAIMS, MAX_EXPLANATION_LENGTH, MAX_WARNING_SIGN_LENGTH, MAX_WARNING_SIGNS, NO_EXTRAS, type Extras } from "./judge-prompt.ts";
import type { JudgeRefusal } from "./ports.ts";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isLabel(value: unknown): value is GeminiReviewLabel {
  return value === "REAL" || value === "FAKE" || value === "UNSURE";
}

function isCertainty(value: unknown): value is GeminiReviewCertainty {
  return value === "low" || value === "medium" || value === "high";
}

function isClaimKind(value: unknown): value is GeminiClaimKind {
  return value === "FACTUAL" || value === "OPINION";
}

function isClaimAssessment(value: unknown): value is GeminiClaimAssessment {
  return (
    value === "SUPPORTED" ||
    value === "CONTRADICTED" ||
    value === "MIXED" ||
    value === "UNVERIFIED" ||
    value === "NOT_APPLICABLE"
  );
}

/** The whole statement, when the quotation leaves out nothing of it but forgiven words such as "TEZKOR:". */
function withoutFiller(quote: string, sourceText: string): string | null {
  const span = restoreClaimQuote(quote, sourceText);
  return span && claimReach([span], sourceText) === "filler" ? sourceText.trim() : null;
}

/** Undefined for something else than a comparison: the claim is then judged without it. */
function readEvent(value: unknown): EventComparison | undefined {
  return isRecord(value) && EVENT_FIELDS.every(field => value[field] === "SAME" || value[field] === "DIFFERENT" || value[field] === "NOT_STATED")
    ? value as EventComparison : undefined;
}

export function parseAssessment(
  value: unknown,
  model: string,
  sourceText: string,
  evidence: TavilyEvidence,
  locale: AppLocale,
  pack: LanguagePack | null,
  acceptUnquoted = false,
  referenceIds: readonly string[] = [],
  /** Told why the answer was refused: one of a few fixed words, never anything from the text. */
  refuse: (why: JudgeRefusal) => null = () => null,
  extras: Extras = NO_EXTRAS,
  details: ClaimDetail[] = [],
): GeminiAssessmentComplete | null {
  if (!isRecord(value)) {
    return refuse("shape");
  }

  const keys = Object.keys(value);
  if (
    keys.length !== 6 ||
    !keys.every((key) =>
      ["label", "certainty", "explanation", "warningSigns", "claims", "coverage"].includes(key),
    ) ||
    !isLabel(value.label) ||
    !isCertainty(value.certainty) ||
    (value.coverage !== "complete" && value.coverage !== "partial") ||
    typeof value.explanation !== "string" ||
    !Array.isArray(value.warningSigns) ||
    value.warningSigns.length > MAX_WARNING_SIGNS ||
    !Array.isArray(value.claims) ||
    value.claims.length < 1 ||
    value.claims.length > MAX_CLAIMS
  ) {
    return refuse("shape");
  }

  const explanation = value.explanation.trim();
  if (
    explanation.length < 10 ||
    explanation.length > MAX_EXPLANATION_LENGTH
  ) {
    return refuse("explanation");
  }

  const warningSigns: string[] = [];
  for (const item of value.warningSigns) {
    if (typeof item !== "string") {
      return refuse("signs");
    }
    const normalized = item.trim();
    // A sign is a side note. One that is empty or too long is left out; it does not cost the whole check.
    if (normalized && normalized.length <= MAX_WARNING_SIGN_LENGTH) warningSigns.push(normalized);
  }

  const claims: GeminiClaim[] = [];
  let downgraded = false;
  let reversed = false;
  // The answer stands, but code had to mend it: a label left out of the quotation, a passage that is not in
  // its source, two passages joined into one. Such an answer is not shown as the most certain kind.
  let mended = false;
  // Code put the claim's assessment together, so the model's own conclusion may say something else.
  let combined = false;
  const optional = [...(extras.statement ? ["statement"] : []), ...(extras.events ? ["event", "problem"] : [])];
  for (const [index, item] of value.claims.entries()) {
    if (!isRecord(item)) {
      return refuse("claim-shape");
    }

    // The fields asked for beyond the usual ones may be missing: the claim is then judged as before.
    const claimKeys = Object.keys(item).filter(key => !optional.includes(key));
    if (
      claimKeys.length !== 6 ||
      !claimKeys.every((key) =>
        ["quote", "kind", "assessment", "explanation", "evidence", "correction"].includes(key),
      ) ||
      typeof item.quote !== "string" ||
      !isClaimKind(item.kind) ||
      !isClaimAssessment(item.assessment) ||
      typeof item.explanation !== "string"
    ) {
      return refuse("claim-shape");
    }

    const whole = isSingleShortStatement(sourceText);
    // "TEZKOR: ..." in one sentence: a quotation that leaves out only the label is the same statement.
    const asQuoted = restoreClaimQuote(item.quote, sourceText, whole);
    const quote = asQuoted ?? (whole ? withoutFiller(item.quote, sourceText) : null);
    mended ||= asQuoted === null && quote !== null;
    const claimExplanation = item.explanation.trim();
    const validPair =
      item.kind === "OPINION"
        ? item.assessment === "NOT_APPLICABLE"
        : item.assessment !== "NOT_APPLICABLE";

    if (
      quote === null || quote.length < 4 ||
      quote.length > MAX_CLAIM_QUOTE_LENGTH ||
      claimExplanation.length < 10 ||
      claimExplanation.length > MAX_CLAIM_EXPLANATION_LENGTH ||
      !validPair
    ) {
      return refuse("claim-quote");
    }

    // One passage that is not in its source is left out; the claim keeps the passages that are.
    const passages = readClaimEvidence(item.evidence, evidence.sources, true);
    if (!passages || (item.kind === "OPINION" && passages.length !== 0)) return refuse("passage");
    mended ||= readClaimEvidence(item.evidence, evidence.sources) === null;
    // The model knows that Uzbekistan's money is not the tenge, but no source it was given says so, and it
    // answers "false" with nothing quoted. A verdict needs a passage. The first such answer is refused, so
    // the model is asked once more; in the last answer the claim becomes "not confirmed", which is true,
    // where the user used to get no answer at all.
    const unquoted = (item.assessment === "SUPPORTED" || item.assessment === "CONTRADICTED") && passages.length === 0;
    if (unquoted && !acceptUnquoted) return refuse("unquoted");
    let correction: Judged["correction"] = null;
    if (item.correction !== null) {
      if (item.kind !== "FACTUAL" || item.assessment !== "CONTRADICTED") return refuse("correction");
      // A replacement fact is optional. Its failure must not erase a separately
      // validated contradiction, but invalid replacements are never published.
      if (isRecord(item.correction) && Object.keys(item.correction).length === 2 &&
        Object.keys(item.correction).every(key => key === "text" || key === "evidence") &&
        typeof item.correction.text === "string") {
        const text = item.correction.text.trim();
        const correctionEvidence = readClaimEvidence(item.correction.evidence, evidence.sources, true);
        mended ||= correctionEvidence !== null && readClaimEvidence(item.correction.evidence, evidence.sources) === null;
        if (text.length >= 4 && text.length <= MAX_CORRECTION_LENGTH &&
          !restoreClaimQuote(text, quote, true) && correctionEvidence?.length) {
          correction = { text, evidence: correctionEvidence };
        }
      }
    }

    const id = `claim-${index + 1}`;
    let judged: Judged = { assessment: item.assessment, explanation: claimExplanation, passages, correction };
    const detail: ClaimDetail = { id };
    const event = extras.events ? readEvent(item.event) : undefined;
    const problem: ClaimProblem | undefined = extras.events && (item.problem === "OUTDATED" || item.problem === "MISLEADING") ? item.problem : undefined;
    if (event && describesOtherEvent(event) && (item.assessment === "SUPPORTED" || item.assessment === "CONTRADICTED")) {
      judged = { ...judged, assessment: "UNVERIFIED", explanation: OTHER_EVENT[locale], correction: null };
      downgraded = true;
    } else if (problem && item.kind === "FACTUAL" && passages.length) {
      judged = withProblem(judged, problem, locale);
      detail.problem = problem;
      combined = true;
    }
    const statement = extras.statement && isRecord(item.statement) ? item.statement : null;
    if (statement && (statement.made === "YES" || statement.made === "NO" || statement.made === "UNKNOWN")) {
      const proof = readClaimEvidence(statement.evidence, evidence.sources, true) ?? [];
      const made: StatementMade = proof.length ? statement.made : "UNKNOWN";
      // The passage that shows it was said must never stand in for a missing one that shows it is true.
      if (unquoted) judged = { ...judged, assessment: "UNVERIFIED", correction: null };
      detail.statement = { made, content: judged.assessment };
      judged = combineStatement(judged, made, proof, locale);
      combined = true;
    }
    const kind: GeminiClaimKind = detail.statement ? "FACTUAL" : item.kind;
    if (detail.statement || detail.problem) details.push(detail);

    // With a reported statement the passage may be the one that shows it was said; without any the verdict is bare.
    const bare = (judged.assessment === "SUPPORTED" || judged.assessment === "CONTRADICTED") && judged.passages.length === 0;
    const checked = validateClaim({ quote, ...judged, unquoted: bare }, { evidence, pack, locale });
    mended ||= checked.mended;
    reversed ||= checked.reversed;
    downgraded ||= checked.downgraded;

    claims.push({
      id,
      quote,
      kind,
      assessment: checked.assessment,
      explanation: checked.explanation,
      evidence: checked.evidence,
      correction: checked.correction,
      needsExternalVerification:
        kind === "FACTUAL" &&
        (checked.assessment === "MIXED" || checked.assessment === "UNVERIFIED"),
    });
  }

  // For one short statement, reject entity-only quotes that omit its relationship.
  const original = sourceText.trim();
  if (isSingleShortStatement(original) &&
    (claims.length !== 1 || claims[0].quote !== original)) return refuse("whole-statement");
  const reach = claimReach(claims.map(claim => claim.quote), original);
  const omitted = value.coverage === "complete" && reach === "partial";
  // Keep strict short-clause validation. Longer posts may contain extra context,
  // so preserve validated evidence but limit the verdict to the quoted portions.
  if (omitted && isShortClauseInput(original)) return refuse("left-out");
  // The model calls a post partly checked because "URGENT!!! ... send this to everyone" stayed outside its
  // quotations. When the quotations hold every word but such forgiven ones, nothing was left unchecked.
  const widened = value.coverage === "partial" && reach === "filler";
  const coverage = omitted ? "partial" : widened ? "complete" : value.coverage;
  const label = deriveClaimLabel(claims, coverage);
  // A page anyone can edit, with no other source beside it, does not carry the most certain kind of verdict.
  const onlyReference = claims.some(claim => (claim.assessment === "SUPPORTED" || claim.assessment === "CONTRADICTED") &&
    !!claim.evidence?.length && claim.evidence.every(passage => referenceIds.includes(passage.sourceId)));

  return {
    status: "complete",
    provider: "gemini",
    model,
    promptVersion: GEMINI_PROMPT_VERSION,
    label,
    // A verdict that code changed is never shown as the model's most certain one.
    certainty: omitted || downgraded ? "low" : (combined || reversed || widened || mended || onlyReference) && value.certainty === "high" ? "medium" : value.certainty,
    explanation: !omitted && !downgraded && !reversed && !combined && value.label === label ? explanation : summarizeValidatedClaims(claims, coverage, locale),
    // The model wrote its signs believing what it has just been refused.
    warningSigns: downgraded || reversed ? [] : warningSigns,
    claims,
    coverage,
    externalSourcesChecked: true,
    searchQueries: evidence.queries ?? [evidence.query],
    sources: evidence.sources.map(({ id, title, url }) => ({ id, title, url })),
  };
}
