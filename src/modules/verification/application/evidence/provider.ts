import { tashkentDate } from "#src/shared/dates.ts";
import type { Lang } from "#src/modules/language/domain/uz-script.ts";
import type { Circuit } from "../circuit.ts";

/**
 * Tells the shared circuit how a provider did. "Unreadable" may be about this one question, "paused" was never asked,
 * and a visitor who left says nothing about the service.
 */
export function reportTo(circuit: Circuit | undefined, id: string, failed: FailureReason | null, signal?: AbortSignal) {
  if (!failed) circuit?.report(id, true);
  else if (failed !== "unreadable" && failed !== "paused" && !signal?.aborted) circuit?.report(id, false);
}

/** A page an evidence provider found: shown as a source, and read by the judge like one. */
export interface EvidencePage {
  title: string;
  url: string;
  content: string;
}

export interface Question {
  text: string;
  /** The language of the text: a table's line is written in it. */
  language: Lang;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  /** The day the text was posted (YYYY-MM-DD), where that is known for certain. Its "today" is that day. */
  postedOn?: string;
}

/** The day that "today" means in this text, in Tashkent. */
export const dayOf = ({ postedOn, now = Date.now }: Pick<Question, "postedOn" | "now">) => postedOn ?? tashkentDate(now());

/** "nothing" is an answer: the provider was reached and has nothing about this. "failed" is not one, and is never shown as one. */
export type FailureReason = "paused" | "timeout" | "rate-limited" | "unreachable" | "unreadable";
export type Finding =
  | { status: "found"; pages: readonly EvidencePage[] }
  | { status: "nothing" }
  | { status: "failed"; reason: FailureReason };

export interface EvidenceProvider {
  readonly id: "cbu-rate" | "population" | "reviewed-fact" | "wikipedia";
  /** "official": a table this site read from a fixed official address. "act": a provision that two people checked against the act. "reference": an encyclopedia page. */
  readonly role: "official" | "act" | "reference";
  /** False when the question is not one for this provider, so that nothing is said about a provider nobody needed. */
  concerns?(question: Question): boolean;
  /** Null when the question is not one for this provider, so nothing was asked. It costs no search credit. */
  find(question: Question): Promise<Finding> | null;
}

export interface Findings {
  official: EvidencePage[];
  act: EvidencePage[];
  reference: EvidencePage[];
  /** Providers that should have answered and did not. */
  failed: EvidenceProvider["id"][];
  /** What each asked provider said, for the counters. */
  outcomes: { id: EvidenceProvider["id"]; outcome: "found" | "nothing" | FailureReason }[];
}

/** Asks every provider at once. Never throws: a provider that breaks is a provider that failed. */
export async function askProviders(providers: readonly EvidenceProvider[], question: Question, circuit?: Circuit): Promise<Findings> {
  const findings: Findings = { official: [], act: [], reference: [], failed: [], outcomes: [] };
  const answers = await Promise.all(providers.map(async provider => {
    try {
      if (circuit && provider.concerns?.(question) !== false && !circuit.allows(provider.id)) {
        return { provider, finding: { status: "failed", reason: "paused" } as const };
      }
      const asked = provider.find(question);
      if (asked === null) return null;
      const finding = await asked;
      reportTo(circuit, provider.id, finding.status === "failed" ? finding.reason : null, question.signal);
      return { provider, finding };
    } catch {
      return { provider, finding: { status: "failed", reason: "unreachable" } as const };
    }
  }));
  for (const answer of answers) {
    if (!answer) continue;
    const { provider, finding } = answer;
    if (finding.status === "found") findings[provider.role].push(...finding.pages);
    if (finding.status === "failed") findings.failed.push(provider.id);
    findings.outcomes.push({ id: provider.id, outcome: finding.status === "failed" ? finding.reason : finding.status });
  }
  return findings;
}
