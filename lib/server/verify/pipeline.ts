import { assessSource } from "../../verify/authority.ts";
import { applySplits, splitOptions } from "../../verify/atomic-claims.ts";
import { checkRate, rateRequest } from "../../verify/cbu.ts";
import { selectClaims } from "../../verify/claims.ts";
import {
  VERIFY_CONTRACT_VERSION, type ClaimResultV5, type PipelineStage, type SourceV5,
  type StageName, type VerificationResultV5, type VerifyLanguage,
} from "../../verify/contract.ts";
import { coverageOf, headlineFor } from "../../verify/coverage.ts";
import { authorityClaim, validateAssessment, type Page } from "../../verify/evidence.ts";
import { compareSnapshot, type FactHistory } from "../../verify/facts.ts";
import { budgetFor, type VerifyFlags } from "../../verify/flags.ts";
import { REGISTRY_VERSION } from "../../verify/registry/index.ts";
import { relevantPassage } from "../../verify/passages.ts";
import { officialQuery } from "../../verify/search-plan.ts";
import { assessTelegramSource, resolveTelegramOrigin } from "../../verify/telegram-origin.ts";
import { tashkentDate } from "../../verify/temporal.ts";
import { prepareText } from "../../verify/text-prep.ts";
import { deadlinesFor, effectiveVerifyProfile, extractionTimeoutMs, providerTimeoutMs, type TimingProfile } from "../../verify/timing.ts";
import { latinOrthography } from "../../verify/uz-script.ts";
import { InvalidProviderData, QuotaError, type SearchHit, type VerifyProviders } from "./providers.ts";

export interface CheckOptions {
  id: string;
  text: string;
  startedAt: number;
  flags: VerifyFlags;
  timing: TimingProfile;
  providers: VerifyProviders;
  // True user cancellation, separate from closing a response stream after acceptance.
  signal: AbortSignal;
  spend: () => Promise<boolean>;
  authorizeInternet?: () => Promise<{ allowed: boolean; configured: boolean }>;
  now?: () => number;
  onStage?: (stage: PipelineStage) => void;
  histories?: readonly FactHistory[];
  /** Supplied exclusively by the authenticated bot adapter. */
  forwardOrigin?: unknown;
  closedDays?: ReadonlySet<string>;
}

function inputScript(text: string, language: VerifyLanguage) {
  const latin = /\p{Script=Latin}/u.test(text);
  if (/\p{Script=Cyrillic}/u.test(text)) return latin ? "mixed" : "cyrillic";
  return latin && language === "uz" ? latinOrthography(text) === "2026" ? "latin2026" : "latin1995" : "other";
}

class Deadline extends Error {}
class UserLimit extends Error {}

async function forClaims(claims: ClaimResultV5[], run: (c: ClaimResultV5) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, claims.length) }, async () => {
    while (next < claims.length) await run(claims[next++]);
  }));
}

export async function verify(options: CheckOptions): Promise<VerificationResultV5> {
  const { flags, timing, providers, startedAt, signal } = options;
  const now = options.now ?? Date.now;
  const { softDeadlineAt } = deadlinesFor(timing, startedAt);
  const profile = effectiveVerifyProfile(timing, flags.profile).profile;
  const budget = budgetFor(flags, profile);
  const today = tashkentDate(startedAt);
  const origin = flags.telegramForwardOriginEnabled ? resolveTelegramOrigin(options.forwardOrigin, today) : null;
  const referenceDate = origin?.date ?? today;
  const prepared = prepareText(options.text.trim());
  const stages = new Map<StageName, PipelineStage["state"]>();
  const queries: VerificationResultV5["queries"] = [];
  const sources: SourceV5[] = [];
  let credits = 0, rejected = 0, deadlineHit = false;
  let permission: ReturnType<NonNullable<CheckOptions["authorizeInternet"]>> | undefined;
  const timeouts = timing.timeoutsMs;
  const stage = (name: StageName, state: PipelineStage["state"]) => {
    if (stages.get(name) !== "failed") stages.set(name, state);
    options.onStage?.({ stage: name, state });
  };
  const invoke = async <T>(name: StageName, cap: number, paid: boolean, fn: (s: AbortSignal) => Promise<T>) => {
    signal.throwIfAborted();
    if (providerTimeoutMs(timing, cap, now(), softDeadlineAt) === null) throw new Deadline();
    if (name !== "rates") {
      if (providers.webEnabled === false) throw new Error("Paid checks disabled");
      if (options.authorizeInternet) {
        const allowed = await (permission ??= options.authorizeInternet());
        if (!allowed.configured) throw new Error("Limiter unavailable");
        if (!allowed.allowed) throw new UserLimit();
      }
      signal.throwIfAborted();
      if (providerTimeoutMs(timing, cap, now(), softDeadlineAt) === null) throw new Deadline();
    }
    if (paid && (++credits > budget.maxCreditsPerCheck || !await options.spend())) throw new QuotaError();
    const ms = providerTimeoutMs(timing, cap, now(), softDeadlineAt);
    if (ms === null) throw new Deadline();
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal.throwIfAborted();
    signal.addEventListener("abort", cancel, { once: true });
    // A single provider timing out is an outage. It need not exhaust the whole check.
    const timer = setTimeout(() => controller.abort(now() >= softDeadlineAt ? new Deadline() :
      new Error("Provider timeout")), ms);
    try {
      const stopped = new Promise<never>((_, reject) => controller.signal.addEventListener("abort",
        () => reject(controller.signal.reason), { once: true }));
      const result = await Promise.race([fn(controller.signal), stopped]);
      if (now() >= softDeadlineAt) throw new Deadline();
      stage(name, "done");
      return result;
    } catch (error) {
      stage(name, "failed");
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  };
  function failed(c: ClaimResultV5, error: unknown, phase: StageName) {
    const deadline = error instanceof Deadline || now() >= softDeadlineAt;
    deadlineHit ||= deadline;
    if (signal.aborted || deadline) {
      c.status = "NOT_CHECKED";
      c.reasons = [signal.aborted ? "cancelled" : "deadline"];
      return;
    }
    c.status = "UNAVAILABLE";
    c.reasons = [error instanceof UserLimit ? "search-rate-limited" : phase === "rates" ? "rates-unavailable" :
      phase === "assess" ? "assess-unavailable" : error instanceof QuotaError ? "search-quota" : error instanceof InvalidProviderData ?
        "search-invalid-response" : "search-unavailable"];
  }
  let extraction: VerificationResultV5["pipeline"]["extraction"] = "fallback";
  let spans;
  const suggest = providers.proposeSplits;
  const extractionCap = extractionTimeoutMs(timing, now(), softDeadlineAt);
  if (suggest && extractionCap && !origin && !signal.aborted) {
    const plan = splitOptions(prepared);
    spans = plan.spans;
    if (plan.options.length) {
      try {
        spans = await invoke("extract", extractionCap, false, async s => {
          const pairs = plan.options.map(({ left, right }) => ({ left, right }));
          const refined = applySplits(plan, await suggest(pairs, s));
          if (!refined) throw new InvalidProviderData();
          return refined;
        });
        extraction = "llm";
      } catch {
        // Preserve every original span on a timeout, rejection or invalid proposal.
        spans = plan.spans;
      }
    }
  }
  const { claims, language, selected, omitted } = selectClaims(prepared, today, budget, spans);
  const searches = new Map<string, Promise<SearchHit[]>>();
  const rates = new Map<string, Promise<unknown>>();
  const readPlan = new Map<ClaimResultV5, SearchHit[]>();
  const reads = new Map<string, SearchHit>();
  const pages = new Map<string, Page>();
  const readErrors = new Map<string, unknown>();
  function finish(c: ClaimResultV5, assessment: ReturnType<typeof validateAssessment>) {
    Object.assign(c, assessment.result);
    sources.push(...assessment.sources);
    rejected += assessment.rejected;
  }

  // Search each claim independently. Never grant an unreviewed hit authority based on its ranking.
  await forClaims(selected, async c => {
    const rate = rateRequest(c, referenceDate);
    try {
      signal.throwIfAborted();
      if (now() >= softDeadlineAt) throw new Deadline();
      if (origin && assessTelegramSource(options.forwardOrigin, authorityClaim(c,today,origin.date)).standing === "primary") {
        c.authenticity = "primary";
        c.scope = "statement-made";
        c.status = "CHECKED";
        c.verdict = "UNVERIFIED";
        c.basis = "evidence";
        c.reasons = ["statement-made-only","model-unverified"];
        return;
      }
      const snapshot = compareSnapshot(origin && !c.asOf ? {...c, asOf:referenceDate} : c, options.histories ?? [], today);
      if (snapshot) return finish(c, snapshot);
      if (rate) {
        c.route = "cbu";
        const pending = rates.get(rate.url) ?? invoke("rates", timeouts.r1, false, s => providers.rates(rate.url, s));
        rates.set(rate.url, pending);
        const data = await pending;
        finish(c, checkRate(c, rate, data, today, options.closedDays));
        return;
      }
      const { query, domains } = officialQuery(c, today);
      const key = JSON.stringify([query.text, query.mode, domains]);
      // Do not spend all credits on discovery. Reserve one basic extraction per five distinct URLs.
      const count = searches.size + 1;
      const reserve = flags.extractEnabled ? Math.ceil(Math.min(count * 2, 8) / 5) : 0;
      if (!searches.has(key) && count + reserve > budget.maxCreditsPerCheck) return;
      const search = searches.get(key) ?? invoke("search", timeouts.r1, true, s => {
        queries.push(query);
        return providers.search(query, domains, s);
      });
      searches.set(key, search);
      const hits = await search;
      const context = authorityClaim(c, today, c.asOf ?? referenceDate);
      const candidates = hits.map(hit => ({ hit, authority: assessSource(hit.url, context) }))
        .filter(({ authority }) => ["primary", "secondary", "official"].includes(authority.standing))
        .sort((a, b) => Number(b.authority.standing === "primary") - Number(a.authority.standing === "primary"));
      if (!flags.extractEnabled || !candidates.length) {
        c.status = "CHECKED"; c.verdict = "UNVERIFIED"; c.basis = "evidence";
        c.reasons = [!hits.length ? "no-sources" : !flags.extractEnabled ? "page-not-read" :
          hits.some(h => assessSource(h.url, context).reason === "document-found-not-read") ?
            "document-found-not-read" : "no-primary-source"];
        return;
      }
      readPlan.set(c, candidates.map(({ hit }) => hit));
    } catch (error) { failed(c, error, rate ? "rates" : "search"); }
  });

  // First page per claim, then seconds in priority order. A shared page costs one read.
  for (const slot of [0, 1]) {
    for (const c of selected) {
      const hit = readPlan.get(c)?.[slot];
      if (hit && reads.size < 8) reads.set(hit.url, hit);
    }
  }
  const list = [...reads.values()];
  const readBatch = async (hits: SearchHit[]) => {
    try {
      const batch = await invoke("read", timeouts.extract, true, s => providers.read(hits, s));
      for (const page of batch) if (hits.some(h => h.url === page.url)) pages.set(page.url, page);
      for (const hit of hits) if (!pages.has(hit.url)) readErrors.set(hit.url, new InvalidProviderData());
    } catch (error) {
      for (const hit of hits) readErrors.set(hit.url, error);
    }
  };
  await Promise.all([list.slice(0, 5), list.slice(5)].filter(group => group.length).map(readBatch));
  const assessments = new Map<string, ReturnType<VerifyProviders["assess"]>>();
  await forClaims(selected, async c => {
    const hits = readPlan.get(c)?.slice(0, 2);
    if (!hits) return;
    const error = hits.find(h => readErrors.has(h.url));
    if (error) return failed(c, readErrors.get(error.url), "read");
    const available = hits.map(h => pages.get(h.url)).filter((p): p is Page => !!p)
      .map(page => ({ ...page, passages: [relevantPassage(c, page.text)] }));
    if (!available.length) return;
    try {
      const key = JSON.stringify([c.displayQuote, available.map(p => p.url)]);
      const pending = assessments.get(key) ?? invoke("assess", timeouts.assess, false, s => providers.assess(c, available, s));
      assessments.set(key, pending);
      const assessment = await pending;
      finish(c, validateAssessment(c, available, assessment, today, referenceDate, options.histories));
    } catch (error) { failed(c, error, "assess"); }
  });

  const coverage = coverageOf(prepared, claims, omitted, rejected);
  const headline = headlineFor(claims, coverage);
  return {
    contract: VERIFY_CONTRACT_VERSION, checkId: options.id, createdAt: new Date(startedAt).toISOString(),
    referenceDate, referenceSource: origin ? "telegram-forward" : "site", input: {
      language, script: inputScript(prepared.text, language), length: prepared.original.length, hiddenChars: prepared.hiddenChars,
    },
    coverage, headline, claims, sources: sources.sort((a, b) => a.id.localeCompare(b.id)), queries, relatedChecks: [],
    pipeline: { profile, extraction, deadlineHit, partial: !coverage.complete,
      stages: [...stages].map(([stage, state]) => ({ stage, state })),
      versions: { registry: REGISTRY_VERSION, prompt: "v5-exact-citation-2" } },
  };
}
