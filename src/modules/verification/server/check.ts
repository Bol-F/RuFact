// The engine with its real services. Tests and measurements replace the network by `fetchImpl`, not the services.
import { tashkentDate } from "#src/shared/dates.ts";
import { runCheck, type AnalysisAssessmentRequest } from "../application/check-engine.ts";
import { evidenceRoute, type EvidenceRoute } from "../application/evidence/route.ts";
import type { CheckServices, TavilyRequest } from "../application/ports.ts";
import { requestGeminiAssessment } from "../infrastructure/gemini-judge.ts";
import { writeSearchQuery } from "../infrastructure/query-writer.ts";
import { doubtfulContradictions } from "../infrastructure/second-judge.ts";
import { requestTavilyEvidence } from "../infrastructure/tavily-search.ts";
import { recordTelemetry } from "../infrastructure/telemetry.ts";

/**
 * Search for the text analyzer. `locale` is the language of the text (or of the interface when the text's language is
 * unknown). Which sites rank higher depends on what the text is about, not on its language: Uzbek official and news
 * sites for Uzbekistan, those and a few international ones for the rest. One search, the wider web included.
 */
export function requestAnalysisEvidence(request: Omit<TavilyRequest, "preferredDomains">, route: EvidenceRoute = evidenceRoute(request.text, tashkentDate(Date.now()))) {
  return requestTavilyEvidence({ ...request, preferredDomains: route.preferredDomains });
}

const SERVICES: CheckServices = {
  search: requestAnalysisEvidence, judge: requestGeminiAssessment, doubt: doubtfulContradictions, writeQuery: writeSearchQuery,
};

/** One check. The counters go to Redis unless the caller collects them itself. */
export const requestAnalysisAssessment = ({ record = recordTelemetry, ...request }: AnalysisAssessmentRequest) =>
  runCheck({ ...request, record }, SERVICES);
