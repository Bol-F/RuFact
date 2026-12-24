// The check that costs nothing: a text that only states an official rate, answered by the bank's own table.
import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import type { Circuit } from "../application/circuit.ts";
import { dayOf, reportTo, type Question } from "../application/evidence/provider.ts";
import { rateClaim, rateVerdict } from "../application/evidence/rate-answer.ts";
import type { GeminiAssessmentComplete } from "../domain/assessment.ts";
import { askRate, rateProvider } from "../infrastructure/official-figures.ts";

/** Null when the usual check has to decide: the text says more than a rate, or the table was not read or settles nothing. */
export async function answerRate(question: Question, locale: AppLocale, circuit?: Circuit): Promise<GeminiAssessmentComplete | null> {
  const { text, language } = question;
  const claim = rateClaim(text, language, dayOf(question));
  if (!claim) return null;
  // A post's own day dates its rate as well as a day named in it.
  const dated = claim.dated || question.postedOn !== undefined;
  if (circuit && !circuit.allows(rateProvider.id)) return null;
  const answer = await askRate(claim.code, claim.date, question);
  reportTo(circuit, rateProvider.id, "failed" in answer ? answer.failed : null, question.signal);
  if ("failed" in answer) return null;
  return rateVerdict(claim, answer.page, dated, question, locale);
}
