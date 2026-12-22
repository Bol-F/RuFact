# RuFact v5: what became of it

The v5 pipeline was built beside the live check in December 2026, never switched on, and retired on 2026-12-22 on the
branch `feat/unified-engine` (owner's approval of the unified-engine plan). There is one engine now:
`lib/server/analysis-search.ts`. How it works is in [`BACKEND_AND_ML.md`](BACKEND_AND_ML.md).

## Why it was retired

It confirmed a claim only when a source repeated its sentence almost word for word. Replayed on 147 development claims it
would have refused all 61 correct confirmations. Two engines also meant two sets of dates, figures, negations, rates and
budgets, so a fix in one missed the other.

## What the live engine took over

| From v5 | Now |
| --- | --- |
| Reviewed registry, authority rules, dated public roles | `data/registry`, `lib/verify/registry`, `lib/verify/authority.ts` |
| Telegram identity by numeric channel ID | `lib/verify/telegram-origin.ts` |
| Uzbek scripts, sentences, numbers, countries | `lib/verify/uz-script.ts`, `segment.ts`, `extractors.ts`, `entities-countries.ts` |
| Amounts from legal acts, checked by two people | `lib/server/evidence/reviewed-facts.ts`, for every check |
| "They said it" apart from "it is true"; outdated, misleading | `lib/verify/finding.ts` |
| A page that calls the quoted sentence false confirms nothing | `lib/verify/language/denial.ts` |
| Ways to write an official rate | `lib/server/evidence/rate-answer.ts`, tests in `tests/verify/routing.test.mjs` |
| Private result token, repeat without cost, cancellation | `lib/server/verify/http.ts` |

Gone: its search plan, exact-sentence evidence rules, claim splitting, coverage and headline, rate table, date parser,
time profiles, browser client and the switches `NEXT_PUBLIC_VERIFY_V5_ENABLED` and `TELEGRAM_VERIFY_V5`.

One v5 rule was measured and not taken over: "a law or an office holder needs the responsible body or two independent
sources". It would have taken away 9 of 20 correct verdicts and prevented none of the wrong ones.

## The v2 API

`POST /api/v2/check`, `GET` and `DELETE /api/v2/check/<id>` stay off (`VERIFY_V5_ENABLED`, never in production). A result is
`{ contract: "rufact-check-v2", checkId, createdAt, analysis, findings }`: `analysis` is the website's own answer, and
`findings` gives the engine's word for each claim (`SUPPORTED`, `CONTRADICTED`, `PARTIALLY_TRUE`, `MISLEADING`,
`OUTDATED`, `CONFLICTING`, `UNVERIFIED`, or no verdict with `OPINION`, `NOT_CHECKED`, `UNAVAILABLE`). Switching it on
needs the owner's separate approval.

## Still open

- All 81 registry records are unreviewed and none of the 72 Telegram channels has a numeric ID. Two independent people
  must review sources and facts ([`data/review`](../data/review/README.md)). Until then no source has official weight
  except the two tables the site reads itself.
- `npm run evaluate:verify -- reviewed-outcomes.json` compares two outcome columns on independently judged events. No such
  results exist yet. Its columns are still called `v4` and `v5`.
