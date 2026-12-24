# Evaluation

How the accuracy of the RuFact check is measured, what the results are, and what has not been measured yet.

The verdict that a user sees comes from a web search (Tavily), a judge model (Gemini) and rules in code.
[VERIFICATION.md](VERIFICATION.md) describes these steps. This document measures that whole check. The statistical
models that rate only the wording of a text are a separate subject: see [the model card](../ml/MODEL_CARD.md).

## Summary

- On the development claims the check is right for 44 of 49 claims in each language: Uzbek, Russian and English (90%,
  saved searches and answers of 21–22 December 2026). One of the 147 answers is wrong.
- This is not the accuracy of the live site. The rules were tuned on the same claims, and 49 claims are few: the 95%
  interval is about 78% to 96%.
- An earlier version, without the second search, was right on 14 of 40 separate Uzbek claims (21 December 2026).
- The usual failure is "not confirmed", not a wrong verdict.
- The final exam, 158 facts that are never used for tuning, has not been run.

## Terms

| Term | Meaning |
| --- | --- |
| Gold answer | The known answer of a test claim: `REAL`, `FAKE`, or `UNSURE` for an opinion, a forecast or a claim nobody can answer |
| Right, wrong | The check gives the gold answer; it gives `REAL` for a false claim or `FAKE` for a true one |
| Unsure, no answer | The check gives `UNSURE` for a claim with a true or false answer; a service failed or a limit was used up |
| Second look | A scoring model is asked whether the sources contradict a claim that the judge called false. It can only withdraw "false" |
| Second search | One more search in another language when the first one led to no verdict |
| Recording | One short row for each claim: identifier, outcome and similar fields, but no claim text and no source |
| Tape | Everything the services answered for each claim: search results and raw model answers |

"Right" is counted out of all claims that were asked, so an unsure or missing answer lowers it.

## Claim sets

| File in `data/eval` | Claims | Content | Use |
| --- | --- | --- | --- |
| `claims.v1.jsonl` | 95: Uzbek 45 (25 Latin, 20 Cyrillic), Russian 25, English 25 | Short stable facts written for testing: 45 true, 39 false, 11 with the gold answer `UNSURE` | Smoke test |
| `claims.v2.jsonl` | 750: 250 facts, each in Uzbek, Russian and English | 134 facts true, 116 false. 50 general, 150 about Uzbekistan, 50 news items of December 2026. 53 Uzbek claims are in Cyrillic | Development and final exam, see the splits |
| `claims.dev3.jsonl` | 72: Uzbek 32 (20 Latin, 6 Cyrillic, 6 mixed), Russian 20, English 20 | 12 posts, 12 quotations, 12 news items, 9 outdated facts, 9 texts with several claims, 6 exchange rates, 6 claims nobody can answer, 6 mixed-script texts | Development only |

In `claims.v2.jsonl` the field `source` names the page against which the answer was checked. A second, blind reading
agreed on all 250 answers. Every five facts in file order hold one general fact, three about Uzbekistan and one news
item, so any first part of the file has the same mix.

UzFact is an outside set of 1,500 Uzbek claims ([Mendeley Data](https://data.mendeley.com/datasets/39bgpckft3),
CC BY 4.0). Samples of 20 and 40 claims were used for the results below. The set is not in the repository and has to be
downloaded by hand.

### Splits

`data/eval/splits.v2.json` gives each of the 250 facts of `claims.v2.jsonl` one use, the same in all three languages:

| Part | Facts | General / Uzbekistan / news | Allowed use |
| --- | --- | --- | --- |
| `dev` | 50 | 10 / 30 / 10 | Finding and tuning rules, prompts and models |
| `exam` | 158 | 33 / 91 / 34 | One final run. Never read while the check is being changed |
| `excluded` | 42 | 7 / 29 / 6 | None: 37 are too close to a `dev` fact (mostly the same source page), and 5 were read while a feature was written |

One `dev` fact was badly worded and was rewritten after the run. It has no saved answer yet, so results on saved answers
cover 49 facts, or 147 claims in three languages.

Unit tests (`npm run test:unit -- tooling`) check that every fact is in one part, that no exam fact shares a source page
with a development fact, and that `claims.dev3.jsonl` repeats no fact outside `dev`.

### Limits of the sets

- All claims are short. The longest has 184 characters, so long texts are not tested.
- 41 of the 50 development facts were taken from English pages. This favours a search in English.
- News claims age. A run made months later cannot be compared with a run made in December 2026.
- The same 49 facts are asked in three languages, so the 147 claims are not 147 independent cases.
- The sets show failures on common facts. They cannot show that a language works well on real posts and news.

## Rules for an honest result

1. A result on claims that were used for tuning is called a development result, never the accuracy of the site.
2. The exam runs once, for the final figure, and is never used for tuning. Afterwards its facts are spent.
3. Every figure is quoted with its date, its sample size and an interval.
4. A missing answer counts as not right. A claim is not removed because a service failed.
5. A claim whose answer is disputed does not belong in a set. Four claims about the date of independence were rewritten
   for this reason.
6. Two versions are compared on the same claims and, where possible, on the same saved search results.
7. Intervals for a comparison draw whole source pages, because claims checked against one page are not independent.
8. A replay never invents an answer. A row is marked `exhausted` when the code asks for something the tape does not hold.
9. The code is committed before a live run, so that the commit stored beside the run names the code that was measured.

At 49 claims only large changes are visible. Showing a change of 5 points needs about 190 to 470 claims compared in pairs.

## Tools

`scripts/evaluate-claims.mjs` runs the same check engine as the site, for all three languages.
`scripts/evaluation-report.mjs` holds the splits, the comparison and the statistics. All commands run from the
repository root. Live commands need `GEMINI_API_KEY` and, for a search, `TAVILY_API_KEY` in `.env.local`. `GEMINI_MODEL`
names the judge model to measure; the default is `gemini-3.5-flash-lite`.

| Mode | Services called | Purpose |
| --- | --- | --- |
| `score` | None | Count the outcomes of one recording, with `--by-topic` for each topic |
| `baseline` | None | Replay all saved development claims and print one row per language |
| `replay` | None by default | Send saved search results and saved answers through the present code |
| `compare` | None | Compare two recordings claim by claim |
| `record` | Tavily and Gemini | Make a new recording and, with `--tape`, a new tape |

### Offline replay

Run the baseline before every commit that touches the check. To compare a change with the version before it, save the
rows first:

```bash
node --experimental-strip-types scripts/evaluate-claims.mjs baseline --out data/eval/tapes/before.jsonl
# change the code, then:
node --experimental-strip-types scripts/evaluate-claims.mjs baseline --before data/eval/tapes/before.jsonl
```

The command reads `data/eval/tapes/baseline.tape.jsonl` and names what the tape lacks, for example "false" verdicts
without a saved second look. A replay is offline unless `--judge`, `--second-live` or `--again-live` is given: every
network call is blocked, and an attempted call makes the run fail.

### Live measurement

The first command makes a new tape. The second one adds the second search for the claims that got no verdict. The third
one measures a change to a prompt or a model on the saved search results, without search credits:

```bash
mkdir data/eval/tapes   # only if the folder does not exist yet
node --env-file=.env.local --experimental-strip-types scripts/evaluate-claims.mjs record data/eval/tapes/new.jsonl --tape data/eval/tapes/new.tape.jsonl --claims data/eval/claims.v2.jsonl --split dev --lang uz --backup --second --limit 10
node --env-file=.env.local --experimental-strip-types scripts/evaluate-claims.mjs replay data/eval/tapes/new.tape.jsonl data/eval/tapes/again.jsonl --tape data/eval/tapes/again.tape.jsonl --claims data/eval/claims.v2.jsonl --split dev --lang uz --backup --second --again auto --again-live --limit 10
node --env-file=.env.local --experimental-strip-types scripts/evaluate-claims.mjs replay data/eval/tapes/new.tape.jsonl data/eval/tapes/prompt.jsonl --judge --tape data/eval/tapes/prompt.tape.jsonl --claims data/eval/claims.v2.jsonl --split dev --lang uz --backup --second --limit 10
```

The script does not ask the official tables (exchange rates, population) or the reviewed legal amounts, which the site
reads itself. It therefore searches for a text that the site answers from the bank's rate table.

### Comparison of two runs

```bash
node scripts/evaluate-claims.mjs compare data/eval/tapes/new.jsonl data/eval/tapes/prompt.jsonl --claims data/eval/claims.v2.jsonl --split dev --lang uz
```

For each language and topic the output holds the counts before and after, the change in right answers with a 95%
interval, and the p-value of an exact sign test. It then lists each claim that became right or wrong and states whether
the release rule holds. Claims that one run lacks are left out and counted.

### Options

| Option | Effect |
| --- | --- |
| `--claims <file>` | Another claim file. The default is `claims.v1.jsonl` |
| `--split dev\|exam`, `--lang uz\|ru\|en`, `--per-stratum K` | Choose claims; the last one takes at most K for each language and script (`record`) |
| `--second`, `--second-live` | Use the second look; `--second-live`, given with `--second`, asks the scoring model now instead of reading the tape |
| `--backup` | Ask the backup model when the main one refuses or is down, as the site does |
| `--again uz\|ru\|en\|auto` | Add the second search from the tape; `auto` takes the language that the site would take |
| `--again-live`, `--hand` | Ask the second search now; `--hand` uses the claim's own translation and its saved pages, without a credit |
| `--events` | Ask the judge to compare events part by part and to name outdated and misleading claims. Not used by the site |
| `--reference`, `--fresh-reference` | Also ask Uzbek Wikipedia for Uzbek claims, which the site does not do; the second one ignores saved answers |

### Limits the tools enforce

| Limit | Behaviour |
| --- | --- |
| Number of claims | `record`, and `replay` with `--judge`, `--again-live` or `--second --second-live`, refuse to run without `--limit N` |
| Exam | The same runs refuse exam claims without `--exam` |
| Search credits | `record` takes one Tavily credit for each claim. `--again-live` takes up to one. `replay --judge` takes none |
| Gemini calls | `record` and `--judge` make one or two judge calls for each claim. The second look and the second search add their own |
| Pace | At least 5 s between claims that ask the judge, 3 s for each second look, 6.5 s for each Wikipedia request |
| Refusals | `record` and `replay --judge` stop when two claims in a row are refused for a used-up limit |
| Resuming | The same command continues where the file ends. A file is not continued with other settings |

A live run prints the expected cost first and the searches, credits, calls and tokens really used at the end. Beside each
output of `record` and `replay` stands a `.meta.json` file with the settings, the commit and fingerprints of the claims.

The script uses the site's provider keys, but its credits are not counted in the site's own ledger. This has two effects:

- Tavily's free plan has 1,000 credits a month, and the site may use up to 950 of them (`INTERNET_MONTHLY_MAX_CREDITS`,
  default). Lower that value for a month with a large measurement.
- The free Gemini plan allows 500 requests a day for the main judge model and another 500 for the backup model (noted on
  21 December 2026). A run that uses them up leaves the site without a judge until midnight Pacific time. Check the
  provider's current limits before a large run.

### Tapes and recordings

Tapes stay in `data/eval/tapes/`, which git ignores. They hold text of other sites and raw model answers, which are not
the project's to publish. They hold no request, and therefore no key and no prompt. A fresh clone has no tapes, so
`baseline` fails there, and the results below can be repeated only with the original tapes or a new live run.

Recordings hold no text and may be committed to `data/eval/runs/`. The first live run is there and can be scored offline:

```bash
node scripts/evaluate-claims.mjs score data/eval/runs/2026-12-19-v4-gemini-3.5-flash-lite.jsonl
```

### Reviewed outcomes

`npm run evaluate:verify -- reviewed-outcomes.json` is a stricter offline report for outcomes that independent reviewers
have labelled. Each row holds an event, its unit (`claim` or `headline`), its language group (`stratum`), its gold
verdict, the verdict of the `candidate` version and optionally of a `baseline` version. Translations are marked as
`parity` rows and do not enlarge the sample. No such outcomes exist yet.

For claims, the report tests these targets against a one-sided 95% bound: falsely supported at most 2%, falsely
contradicted at most 3%, "supported" right in at least 95%, "contradicted" right in at least 90%, primary source found in
at least 70%. Uzbek as a whole has the same first two targets. Russian, English and each Uzbek script alone have 5% for
both, and texts in mixed script have no target. A sample that is too small is reported as `insufficient`: 2% needs
at least 149 relevant events without an error. The targets are proposals and have not been approved as release criteria.
The report never approves a release: it always states `human-review-required`.

The counters of the live site show how often it says "not confirmed", not whether a verdict is right. The command
`node --env-file=.env.local scripts/read-telemetry.mjs 7` prints them for seven days ([OPERATIONS.md](OPERATIONS.md)).

## Results

Intervals in this section are Wilson 95% intervals. The `baseline` command prints intervals that draw whole source pages;
for Uzbek that is 81% to 98%.

### Present check, development claims

Saved searches and answers of 21–22 December 2026, 49 claims per language, second look included. The judge was
`gemini-3.5-flash-lite`, the backup `gemini-3.1-flash-lite` and the scoring model `gemini-decision-2`.

| Language | Right | 95% interval | Wrong | Unsure | No answer | Search credits per check |
| --- | --- | --- | --- | --- | --- | --- |
| Uzbek | 44 (90%) | 78–96% | 0 | 2 | 3 | 1.37 |
| Russian | 44 (90%) | 78–96% | 1 | 3 | 1 | 1.00 |
| English | 44 (90%) | 78–96% | 0 | 4 | 1 | 1.00 |

- For Uzbek the second search is included. For three of the five claims without a right answer Gemini was
  overloaded during the recording. The `baseline` command shows the three claims without an answer as one without an
  answer and two for which the tape lacks a step.
- For Russian and English the second search is not included, because it has not been measured.
- The second look for Russian and English was measured on 21 December 2026, but its raw answers were not saved. The
  `baseline` command therefore shows the state before it: Russian 45 right and 2 wrong, English 44 right and 3 wrong.
- The choice of sites by subject was introduced later and is not part of these figures.

### Other measurements

| Date | Claims | Version | Right | 95% interval | Unsure | Wrong | No answer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-19 | 29 from `claims.v1.jsonl`, all languages | First live run | 25 (86%) | 69–95% | 1 | 0 | 3 |
| 2026-12-20 | 20 from UzFact | With the year rule | 7 (35%) | 18–57% | 12 | 0 | 1 |
| 2026-12-21 | 40 others from UzFact | Without the second search | 14 (35%) | 22–50% | 24 | 1 | 1 |
| 2026-12-21 | 50 Uzbek `dev` claims, live | Without the second look and second search | 28 (56%) | 42–69% | 15 | 4 | 3 |
| 2026-12-21 | 50 Russian `dev` claims, live | The same | 46 (92%) | 81–97% | 1 | 2 | 1 |
| 2026-12-21 | 50 English `dev` claims, live | The same | 45 (90%) | 79–96% | 1 | 3 | 1 |

The first live run asked 40 claims. Four with a disputed answer and seven refused by the provider's rate limit were left
out. Half of its checks took less than 2.7 s and nine in ten less than 5.2 s. For the 150 live `dev` checks of
21 December 2026 these times were 5.6 s and 8.9 s. Neither run contains a second search.

## What changed the accuracy

| Date | Change | Measured on | Effect |
| --- | --- | --- | --- |
| 2026-12-20 | A confirmed claim needs every year it names in the cited source | 20 UzFact claims, same answers | Wrong 2 → 0, right 8 → 7 |
| 2026-12-21 | Second look at "false" | 147 `dev` claims, same searches | Wrong 8 → 1, right 118 → 115 |
| 2026-12-22 | The year may stand anywhere in the cited source, not only in the quotation | 49 Uzbek `dev` claims | Right 26 → 29, wrong stays 0 |
| 2026-12-22 | Second search in English for Uzbek claims without a verdict | 49 Uzbek `dev` claims | Right 29 → 44, wrong stays 0, credits per check 1.00 → 1.37 |
| 2026-12-22 | Search query built from the most checkable sentence of a post | 24 posts, 9 of them judged | Pages found that the bare claim finds: 24% → 72%. Right 3 → 7 of 9, wrong 0 |
| 2026-12-22 | One set of evidence rules for all three languages | 147 `dev` claims | English right 45 → 44, nothing else changed |
| 2026-12-25 | A greeting and an ordinary hashtag leave nothing unchecked | The same claims and answers, put into posts | With a greeting or topic tags confirmed as often as without them: 70, before 0. With a tag that repeats a name 68, before 22. With a number, a statement or a denial in the tag still 0 |

The change to one set of rules was accepted because one standard for three languages was its purpose. The lost claim names
a year that the quoted page never states.

For the second search of Uzbek claims, an English query led to 44 right answers of 48 (92%, 80–97%) and a Russian one to
39 (81%, 68–90%), both written by the site (22 December 2026). Queries written by hand led to 43 and 39. One of the 49
claims is left out because Gemini was overloaded in one run. About half of the difference comes from such
overload, not from the language.

## Findings about failures

- **Wrong answers were true claims called false.** This holds for all 8 wrong answers on the 147 claims (21 December
  2026). The judge took a similar event as proof. The second look removes most of these errors.
- **The first Uzbek search often finds too little.** Few pages about world events are in Uzbek. The second search helps.
- **The judge accepts false years.** Both wrong answers on the first 20 UzFact claims confirmed one. Code now stops this.
- **A request in the prompt is not enough.** The judge sometimes ignored the instruction that a more exact date or a
  rounded number is no contradiction. Such rules are therefore also checked in code.
- **Overload looks like failure.** A run that is faster than the provider's rate limit measures the limit, not the check.

The code rules were attacked with true claims made false (saved answers, 22 December 2026). They stopped 79 of 80 claims
with a changed number. They stopped a changed year in 13 of 15 Uzbek, 16 of 16 Russian and 15 of 15 English claims, and an
added "not" in 2 of 2 Russian and 5 of 7 English claims. In a separate test of 34 claims with a wrong year one passed,
because its source also mentions that year. The rule for a page that calls the quoted sentence false changed none of about
460 saved answers (22 December 2026).

## Acceptance criteria for a change

A change to a prompt, a rule, a model or the search is accepted when all of these hold:

1. **Release rule.** In a paired comparison the newly wrong answers do not outnumber the newly right ones. `compare` and
   `baseline --before` print the result.
2. The offline baseline ran on the changed code before the commit.
3. An evidence rule works for Uzbek in both scripts, Russian and English, with the same test for each.
4. No exam claim was used to find or choose the change.
5. A step that cannot be judged on saved answers is measured live on development claims. The project owner has accepted
   exceptions; they are listed under "Not measured yet".

## Not measured yet

- The accuracy on unseen facts, because the exam has not been run.
- In use on the site without a live measurement: sites chosen by subject, the second search for Russian and English, the
  separate answers to "was it said" and "is it true", and the effect of the official tables on right answers. Live reads of
  these tables took 0.2 to 1.2 s (22 December 2026).
- The second search in English on claims taken from Uzbek pages.
- `claims.dev3.jsonl`, and so real quotations, outdated facts, mixed scripts and several claims in one text. The
  project owner has not checked its answers yet (22 December 2026). The 66 claims that are not exchange rates need about
  66 credits.
- The comparison of events field by field. It is built and switched off (`compareEvents`).
- The sentence of the prompt about greetings and hashtags, as reworded on 25 December 2026. The rule in code was measured
  on saved answers (see above), but these were given to the older wording, and no saved claim has a greeting or a tag.
- Long texts, and whether six claims with long fields fit into the judge's limit of 4,096 output tokens.

## Open improvements, in order

1. Judge the 25 claims already searched with sites chosen by subject. If right answers are lost, choose by language again.
2. Record the second look for Russian and English, and the three Uzbek claims lost while Gemini was overloaded.
3. Measure the second search for Russian and English and on claims from Uzbek pages (about 35 credits).
4. Measure real quotations, the comparison of events and the 12 news claims of `claims.dev3.jsonl` (about 15 credits).
5. Run the exam once, in January 2027 at the earliest: 158 facts in Uzbek and 50 each in Russian and English (about 335
   credits).
6. Give the judge more evidence for each credit: three excerpts from a page instead of two, and more than 1,500
   characters.
7. Give the judge the publication date of each source.
8. Compare a stronger judge (`gemini-3.8-flash` or a higher thinking level) on claims whose sources hold the fact.
9. Compare an Uzbek query in the script the user typed with a converted one.
10. Build a test set of real Uzbek rumours. Factchecknet.uz is the only real Uzbek fact-check archive that was found. Its
    texts are "all rights reserved", so its publisher has to give permission first.
11. Teach language detection to answer "other language". Stop when a real Uzbek text is lost, above all one in Cyrillic.

For December 2026 the approved measuring budget is 150 search credits and 200 model calls a day. 54 credits were left on
22 December 2026.

Three questions need a decision by the project owner: whether search results or verdicts may be reused for other users
(today they are not; the plan is to count repeated texts first), whether a text with nothing to check may skip the search,
and what a long post should say when every checked claim is supported but other words remain (today "not confirmed").

## Rejected alternatives

| Alternative | Why it was rejected |
| --- | --- |
| A model that decides true or false from wording | It cannot know facts. The Uzbek trial was right on 66.9% of 999 unseen UzFact claims and on 57.5% of 40 claims written separately (20 December 2026) |
| A large local model in the ML service | Its free server has 512 MB of memory, and the service already used 232 MB (local measurement, 20 December 2026) |
| Google Search inside Gemini as the source of evidence | Its results may not be cached or stored (terms read on 13 December 2026) |
| A second checking pipeline that accepts only sentences repeated almost word for word | It would have refused all 61 correct confirmations on the 147 `dev` claims (22 December 2026). Two pipelines also need every fix twice |
| Requiring the responsible body or two independent sources for laws and office holders | It would have removed 9 of 20 correct verdicts and prevented no wrong one (22 December 2026) |
| The backup model as the main judge | 117 right and 12 wrong, against 118 and 8 for the main model (147 `dev` claims, 21 December 2026, before the second look) |
| A second search for every Uzbek claim | 35 of 49 right, against 37 when it runs only without a verdict, with 1 wrong each (Russian search, 21 December 2026). It also costs a credit for every check |
| Uzbek Wikipedia as an extra source | On mixed claims it changed little: 29 of 49 right with it, 28 without. On 40 UzFact claims it helped: 33 right, against 14 (both 21 December 2026). It would send search words to a new recipient, so it stays off until the owner decides |
| Returning a credit when the outcome of a call is unknown | It would remove the spending limit exactly while the provider is failing |
| Asking the backup model after a timeout | There is no time left within the limit of one check |

## Figures on the model page

The page `/model` shows results of the whole check in three languages. These figures are typed in by hand. When a later
measurement replaces them, change four files together: `ModelTransparency.tsx` and `ModelUzbek.tsx` in
`src/modules/model-info/ui/`, `tests/e2e/rufact.spec.ts` and `tests/e2e/header-model-info.spec.ts`.
The page also describes the steps of the check, so a change to the steps needs a change there. The figures of the wording
models are read from `ml/artifacts/metrics.json` and `ml/artifacts/en/metrics.json`, but both test files also hold some of
them as text.
