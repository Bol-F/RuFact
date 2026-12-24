// Reads the official tables of `application/evidence/official-tables.ts` over the network and remembers them for a while.
import { cyrillicToLatin1995 } from "#src/modules/language/domain/uz-script.ts";
import { tashkentDate } from "#src/shared/dates.ts";
import { createAbortScope } from "#src/platform/http/abort-scope.ts";
import { readBoundedText } from "#src/platform/http/bounded-text.ts";
import { isRequestFault } from "../application/circuit.ts";
import { POPULATION_URL, populationAsked, populationPage, rateAsked, ratePage, rateUrl, readRate, type Currency } from "../application/evidence/official-tables.ts";
import { dayOf, type EvidencePage, type EvidenceProvider, type FailureReason, type Finding, type Question } from "../application/evidence/provider.ts";

const TIMEOUT_MS = 2_500;
const MAX_RESPONSE_BYTES = 64_000;
const HOUR = 3_600_000;
const MAX_CACHED = 100;

/** Each figure as its table gives it, for one table and one day. It holds nothing about who asked or what for. */
const cache = new Map<string, { until: number; page: unknown }>();
/** Visitors who ask for the same table at the same moment wait for one request. */
const reading = new Map<string, Promise<{ body: unknown } | { failed: FailureReason }>>();
/**
 * A rate is answered before a check is counted, so these requests have a ceiling of their own. Without it many visitors
 * asking for many days could make the bank block this site. Past it the text is checked in the usual way.
 */
const READS_A_MINUTE = 30;
let reads: number[] = [];
export const forgetOfficialFigures = () => { cache.clear(); reading.clear(); reads = []; };

/** One request, for everybody who waits for it: it stops after its own time, not when one visitor leaves. */
async function read(url: string, fetchImpl: NonNullable<Question["fetchImpl"]>): Promise<{ body: unknown } | { failed: FailureReason }> {
  const scope = createAbortScope(undefined, TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, { method: "GET", cache: "no-store", redirect: "error", signal: scope.signal, headers: { Accept: "application/json" } });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      // "Not found" is about this day, not about the service.
      return { failed: response.status === 429 ? "rate-limited" : isRequestFault(response.status) ? "unreadable" : "unreachable" };
    }
    const text = await readBoundedText(response, { maxBytes: MAX_RESPONSE_BYTES, signal: scope.signal });
    try { return { body: JSON.parse(text) }; } catch { return { failed: "unreadable" }; }
  } catch {
    return { failed: scope.signal.aborted ? "timeout" : "unreachable" };
  } finally {
    scope.cleanup();
  }
}

/** `usable` says whether the answer is a table we can read. Only such an answer is kept: a passing fault is asked again. */
async function table(url: string, keepMs: number, usable: (page: unknown) => boolean,
  { signal, timeoutMs = TIMEOUT_MS, fetchImpl = fetch, now = Date.now }: Question): Promise<{ page: unknown } | { failed: FailureReason }> {
  const known = cache.get(url);
  if (known && known.until > now()) return { page: known.page };
  let request = reading.get(url);
  if (!request) {
    reads = reads.filter(at => at > now() - 60_000);
    if (reads.length >= READS_A_MINUTE) return { failed: "paused" };
    reads.push(now());
    request = read(url, fetchImpl).finally(() => { if (reading.get(url) === request) reading.delete(url); });
    reading.set(url, request);
  }
  const scope = createAbortScope(signal, timeoutMs);
  const left = new Promise<{ failed: FailureReason }>(resolve => {
    const leave = () => resolve({ failed: "timeout" });
    if (scope.signal.aborted) leave(); else scope.signal.addEventListener("abort", leave, { once: true });
  });
  try {
    const answer = await Promise.race([request, left]);
    if ("failed" in answer) return answer;
    if (!usable(answer.body)) return { failed: "unreadable" };
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value as string);
    cache.set(url, { until: now() + keepMs, page: answer.body });
    return { page: answer.body };
  } finally {
    scope.cleanup();
  }
}

/** The archive's answer for one currency and day. Kept for an hour while the day is still running, for a day afterwards. */
export async function askRate(code: Currency, date: string, question: Question): Promise<{ page: unknown } | { failed: FailureReason }> {
  const today = tashkentDate((question.now ?? Date.now)());
  return table(rateUrl(code, date), date < today ? 24 * HOUR : HOUR, body => readRate(body, code, date, question.language) !== null, question);
}

const finding = (page: EvidencePage | null): Finding => page ? { status: "found", pages: [page] } : { status: "nothing" };

export const rateProvider: EvidenceProvider = {
  id: "cbu-rate", role: "official",
  concerns: question => rateAsked(question.text, dayOf(question)) !== null,
  find(question) {
    const asked = rateAsked(question.text, dayOf(question));
    return asked && askRate(asked.code, asked.date, question).then(answer => "failed" in answer ? { status: "failed", reason: answer.failed }
      : finding(ratePage(answer.page, asked.code, asked.date, question.language)));
  },
};

export const populationProvider: EvidenceProvider = {
  id: "population", role: "official",
  // Latin or Cyrillic Uzbek: the words are looked for in both, the dates in the text as written.
  concerns: ({ text }) => populationAsked(`${text}\n${cyrillicToLatin1995(text)}`),
  find(question) {
    const { text, language } = question;
    if (!populationProvider.concerns?.(question)) return null;
    return table(POPULATION_URL, 24 * HOUR, body => populationPage(body, text, language) !== null, question)
      .then(answer => "failed" in answer ? { status: "failed", reason: answer.failed } : finding(populationPage(answer.page, text, language)));
  },
};

/** The official tables a text can be about. Each decides from the text whether it is asked. */
export const OFFICIAL_PROVIDERS: readonly EvidenceProvider[] = [rateProvider, populationProvider];
