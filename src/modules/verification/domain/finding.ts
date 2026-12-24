// What the engine knows about one claim, before it is put into the public answer. The public answer has fewer words:
// it cannot say "they did say it, but it is not true" in one label. The rules below decide which label is honest then,
// and the explanation says the rest. Shared by the website, the bot and the v2 API, so that they never differ.
import type { GeminiClaim, GeminiClaimAssessment, GeminiClaimCorrection, GeminiClaimEvidence } from "./source-review.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { MAX_CLAIM_EVIDENCE } from "./claim-evidence.ts";
import type { Authenticity, ClaimStatus, ClaimVerdict } from "./contract.ts";

/** Do the sources show that this person or body said it? Finding nothing is "UNKNOWN", never "NO". */
export type StatementMade = "YES" | "NO" | "UNKNOWN";
/** What else is wrong with a claim whose details agree with the sources. */
export type ClaimProblem = "OUTDATED" | "MISLEADING";
/** The parts of an event, compared one by one. */
export const EVENT_FIELDS = ["actor", "action", "place", "date", "number"] as const;
export type FieldMatch = "SAME" | "DIFFERENT" | "NOT_STATED";
export type EventComparison = Record<(typeof EVENT_FIELDS)[number], FieldMatch>;

export interface ClaimDetail {
  id: string;
  /** The content's own assessment, when the claim reports what somebody said. */
  statement?: { made: StatementMade; content: GeminiClaimAssessment };
  problem?: ClaimProblem;
}

export interface ClaimFinding {
  id: string;
  status: ClaimStatus;
  verdict: ClaimVerdict | null;
  /** Only for a claim that reports what somebody said. Apart from the verdict, which is about what was said. */
  authenticity?: Authenticity;
}

type Outcome = "said-true" | "said-false" | "said-open" | "said-opinion" | "not-said" | "true-only" | "false-only" | "opinion-only" | "open";

const COPY: Record<AppLocale, Partial<Record<Outcome, string>>> = {
  uz: {
    "said-true": "Bu gap haqiqatan aytilgan, mazmunini ham manbalar tasdiqlaydi.",
    "said-false": "Bu gap haqiqatan aytilgan, lekin manbalar uning mazmunini rad etadi.",
    "said-open": "Bu gap haqiqatan aytilgan. Uning mazmuni to‘g‘ri ekanini manbalar tasdiqlamaydi.",
    "said-opinion": "Bu gap haqiqatan aytilgan. Uning o‘zi fikr yoki taxmin, uni rost yoki yolg‘on deb bo‘lmaydi.",
    "not-said": "Manbalarga ko‘ra, bu gap bunday aytilmagan.",
    "true-only": "Gapning mazmunini manbalar tasdiqlaydi, lekin uni aynan shu shaxs yoki tashkilot aytgani topilmadi.",
    "false-only": "Manbalar gapning mazmunini rad etadi. Uni aynan shu shaxs yoki tashkilot aytgani ham topilmadi.",
    "opinion-only": "Bu gapni aynan shu shaxs yoki tashkilot aytgani topilmadi. Bu uning o‘ylab topilganini anglatmaydi.",
  },
  ru: {
    "said-true": "Это действительно было сказано, и источники подтверждают само утверждение.",
    "said-false": "Это действительно было сказано, но источники опровергают само утверждение.",
    "said-open": "Это действительно было сказано. Верно ли само утверждение, источники не подтверждают.",
    "said-opinion": "Это действительно было сказано. Само высказывание — мнение или прогноз, его нельзя назвать правдой или ложью.",
    "not-said": "По данным источников, этого в таком виде не говорили.",
    "true-only": "Источники подтверждают само утверждение, но не найдено, что его высказал именно этот человек или эта организация.",
    "false-only": "Источники опровергают само утверждение. Не найдено и того, что его высказал именно этот человек или эта организация.",
    "opinion-only": "Не найдено, что это сказал именно этот человек или эта организация. Это не значит, что высказывание выдумано.",
  },
  en: {
    "said-true": "This was really said, and the sources support what was said.",
    "said-false": "This was really said, but the sources contradict what was said.",
    "said-open": "This was really said. The sources do not confirm that it is true.",
    "said-opinion": "This was really said. What was said is an opinion or a forecast, so it is neither true nor false.",
    "not-said": "According to the sources, this was not said in this way.",
    "true-only": "The sources support what was said, but nothing found shows that this person or body said it.",
    "false-only": "The sources contradict what was said. Nothing found shows that this person or body said it either.",
    "opinion-only": "Nothing found shows that this person or body said it. That does not mean it was made up.",
  },
};

/**
 * The public assessment of each outcome. A true report of a false statement is not "false", and not "true" either.
 * A true report of an opinion is not "true" either: the judge may take a false fact for an opinion, and the fact would
 * then be shown as confirmed because somebody said it. The explanation still says that it was really said.
 */
const PUBLIC: Record<Outcome, GeminiClaimAssessment> = {
  "said-true": "SUPPORTED", "said-false": "MIXED", "said-open": "UNVERIFIED", "said-opinion": "UNVERIFIED", "not-said": "CONTRADICTED",
  "true-only": "UNVERIFIED", "false-only": "CONTRADICTED", "opinion-only": "UNVERIFIED", open: "UNVERIFIED",
};

function outcomeOf(made: StatementMade, content: GeminiClaimAssessment): Outcome {
  if (made === "NO") return "not-said";
  const said = made === "YES";
  if (content === "SUPPORTED") return said ? "said-true" : "true-only";
  if (content === "CONTRADICTED") return said ? "said-false" : "false-only";
  if (content === "NOT_APPLICABLE") return said ? "said-opinion" : "opinion-only";
  return said ? "said-open" : "open";
}

const MAX_CLAIM_EXPLANATION_LENGTH = 500;
/** The code's sentence first, then the model's words as far as whole sentences of them fit. */
export function withLead(lead: string | undefined, explanation: string): string {
  if (!lead) return explanation;
  let text = lead;
  for (const sentence of explanation.split(/(?<=[.!?…])\s+/u)) {
    if (text.length + 1 + sentence.length > MAX_CLAIM_EXPLANATION_LENGTH) break;
    text += ` ${sentence}`;
  }
  return text;
}

export interface Judged {
  assessment: GeminiClaimAssessment;
  explanation: string;
  passages: GeminiClaimEvidence[];
  correction: GeminiClaimCorrection | null;
}

/** Joins the two answers about a reported statement. `proof` holds the passages for "they said it" or "they did not". */
export function combineStatement(content: Judged, made: StatementMade, proof: readonly GeminiClaimEvidence[], locale: AppLocale): Judged {
  // A "yes" or a "no" without a passage is only the model's opinion.
  const outcome = outcomeOf(proof.length ? made : "UNKNOWN", content.assessment);
  // One passage for each question where both have one; the browser takes two in all.
  const order = outcome === "not-said" ? [...proof, ...content.passages] : [...proof.slice(0, 1), ...content.passages, ...proof.slice(1)];
  const passages = order.filter((passage, at, all) =>
    all.findIndex(other => other.sourceId === passage.sourceId && other.quote === passage.quote) === at).slice(0, MAX_CLAIM_EVIDENCE);
  return {
    assessment: PUBLIC[outcome], passages, explanation: withLead(COPY[locale][outcome], content.explanation),
    correction: PUBLIC[outcome] === "CONTRADICTED" ? content.correction : null,
  };
}

const PROBLEMS: Record<AppLocale, Record<ClaimProblem, string>> = {
  uz: { OUTDATED: "Bu ilgari to‘g‘ri bo‘lgan, lekin keyin o‘zgargan.", MISLEADING: "Aytilgan tafsilotlar manbalarda bor, lekin matnda muhim holat tushib qolgan va u boshqa taassurot beradi." },
  ru: { OUTDATED: "Раньше это было верно, но с тех пор изменилось.", MISLEADING: "Названные детали есть в источниках, но в тексте упущено важное обстоятельство, и он создаёт другое впечатление." },
  en: { OUTDATED: "This was true earlier, but it has changed since.", MISLEADING: "The details given are in the sources, but the text leaves out an important circumstance and gives a different impression." },
};

/** Outdated and misleading claims have no label of their own in the public answer: "not confirmed", and the reason why. */
export function withProblem(judged: Judged, problem: ClaimProblem, locale: AppLocale): Judged {
  return { ...judged, assessment: "UNVERIFIED", correction: null, explanation: withLead(PROBLEMS[locale][problem], judged.explanation) };
}

/** Passages about other people doing something else somewhere else are about another event: they settle nothing here. */
export function describesOtherEvent(event: EventComparison): boolean {
  return EVENT_FIELDS.filter(field => field !== "number" && event[field] === "DIFFERENT").length >= 3;
}

/** The engine's own words for a finished public claim. The code's later changes to the claim are kept. */
export function findingOf(claim: GeminiClaim, detail?: ClaimDetail): ClaimFinding {
  const { statement, problem } = detail ?? {};
  const authenticity = statement && ({ YES: "secondary-only", NO: "denied", UNKNOWN: "not-found" } as const)[statement.made];
  const spoken = authenticity ? { authenticity } : {};
  // The public answer has no opinion with a passage, so a reported opinion is "not confirmed" there and an opinion here.
  const opinion = claim.kind === "OPINION" || statement?.content === "NOT_APPLICABLE" && statement.made !== "NO";
  if (opinion) return { id: claim.id, status: "OPINION", verdict: null, ...spoken };
  const verdict: ClaimVerdict = claim.assessment === "MIXED" ? statement?.content === "CONTRADICTED" ? "CONTRADICTED" : "CONFLICTING"
    : claim.assessment === "SUPPORTED" || claim.assessment === "CONTRADICTED" ? claim.assessment : problem ?? "UNVERIFIED";
  return { id: claim.id, status: "CHECKED", verdict, ...spoken };
}
