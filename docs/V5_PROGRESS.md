# RuFact v5 progress

Local branch `fix/verify-v5-review` starts at Claude's F0 `e9965e2`. No deployment or production activation. This record supersedes earlier planning assumptions for the implemented path. The original review remains unchanged.

## Milestones

- `c9647df` integrates the pending Unicode work, 113 extractor assertions, Uzbek script and multilingual segmentation tests, jurisdiction and speaker handling, reviewed source policy and Telegram identity checks.
- `3f29821` integrates date-bound public roles and independent evaluation by event, script and unit. Error ceilings use one-sided upper bounds. Quality floors use lower bounds.
- `230de7f` adds bounded routing, rate and provision comparisons, origin grouping, exact citation checks, coverage and a conservative projection for existing clients.
- `22afd0c` connects streaming POST, private GET and explicit DELETE under `/api/v2/check`, plus website and Telegram adapters. The original v4 endpoint, arithmetic, Russian and English classifiers, and Stars handling are retained.

## Operating boundaries

- Default off. For a controlled nonproduction environment use `VERIFY_V5_ENABLED` with existing Gemini, Tavily, Redis and rate-limit configuration. The website also needs `NEXT_PUBLIC_VERIFY_V5_ENABLED` at build time. Only source-enabled requests enter v5. Telegram uses `TELEGRAM_VERIFY_V5` and separately `TELEGRAM_FORWARD_ORIGIN_ENABLED`. Verification refuses production. Roll back by disabling the flags.
- The short profile permits 60 seconds with a 45-second soft deadline and a 65-second client timeout. The 120-second profile remains inactive. A dropped stream permits token recovery. Explicit cancellation stops pending work on the next cancellation poll. Issued calls may still consume credits. Tokens stay in browser memory. Result TTL defaults to one hour and never exceeds 24 hours. The bot keeps undelivered replies for up to 24 hours.
- Deterministic sentence candidates are prioritized by risk, main claim, official decisions and numerical detail. Up to 16 are returned with explicit omissions. Default lite checks up to three, sharing identical requests and batching page reads. No cross-user text cache. An unchecked fact or uncovered text blocks a complete positive headline.
- Search and model output supply candidates only. Reviewed scope, jurisdiction, exact page excerpts, numbers, dates, polarity and common origins constrain verdicts. A quote can authenticate speech without proving its contents. Age alone never proves expiry. The client conservatively maps richer states to the existing interface.
- Structured comparisons are deliberately narrow. The Central Bank route handles explicit official rate expressions. Archive gaps require known closure days. Reviewed histories in `data/facts/histories.json` support exact subject, unit and amount assertions with an optional ISO date prefix. Historical amendments outside reviewed data remain unchecked. No channel scraping or automatic approval.

## Evidence and release blockers

- 408 unit tests and 40 Python tests passed (one Python warning). Typecheck, lint and production build passed. Local production smoke returned 200 on the homepage and 404 on disabled v5 POST, GET and DELETE. One public CBU USD archive request for 2024-03-04 matched the expected response shape. Other providers and Telegram used mocks. No payment was initiated.
- Synthetic regression cases include 203 development, 50 holdout and 19 stress posts. These cases informed implementation and cannot establish independent accuracy. No independently adjudicated results are available. Run `npm run evaluate:verify -- reviewed-outcomes.json` on anonymized event rows using `eventId`, `unit` (claim or headline), `stratum` (uz-latn, uz-cyrl, uz-mixed, en, ru), `gold`, `v5` and optional paired `v4`. Mark translations as parity cases. Measure both wrong confirmations and useful coverage.
- Run `npm run review:registry` for the review queue. All 81 draft records remain unreviewed, and none of 72 Telegram channels has a pinned ID. Only explicitly scoped pinned sources can currently supply primary authority. Two independent reviewers must document source ownership, dates and channels. Public officials, approved provision histories and holiday calendars still require sourced data.
- Before release validate Gemini, Tavily extraction, real Redis concurrency and recovery, authenticated Telegram forwards and browser journeys in staging. Test mixed-script and paraphrased statements independently. Exact textual matching can abstain on accurate paraphrases. The website uses the v4-compatible presentation, the bot responds inline with a shorter timeout, and broad historical search, long-running background jobs and a public archive remain outside this implementation. Production activation requires separate approval.
