import { tashkentDate } from "../../verify/temporal.ts";
import type { Lang } from "../../verify/uz-script.ts";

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
export type FailureReason = "timeout" | "rate-limited" | "unreachable" | "unreadable";
export type Finding =
  | { status: "found"; pages: readonly EvidencePage[] }
  | { status: "nothing" }
  | { status: "failed"; reason: FailureReason };

export interface EvidenceProvider {
  readonly id: "cbu-rate" | "population" | "wikipedia";
  /** "official": this site read it from a fixed official address. "reference": an encyclopedia page. */
  readonly role: "official" | "reference";
  /** Null when the question is not one for this provider, so nothing was asked. It costs no search credit. */
  find(question: Question): Promise<Finding> | null;
}

export interface Findings {
  official: EvidencePage[];
  reference: EvidencePage[];
  /** Providers that should have answered and did not. */
  failed: EvidenceProvider["id"][];
  /** What each asked provider said, for the counters. */
  outcomes: { id: EvidenceProvider["id"]; outcome: "found" | "nothing" | FailureReason }[];
}

/** Asks every provider at once. Never throws: a provider that breaks is a provider that failed. */
export async function askProviders(providers: readonly EvidenceProvider[], question: Question): Promise<Findings> {
  const findings: Findings = { official: [], reference: [], failed: [], outcomes: [] };
  const answers = await Promise.all(providers.map(async provider => {
    try {
      const asked = provider.find(question);
      return asked === null ? null : { provider, finding: await asked };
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
