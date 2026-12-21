# Plan: better accuracy and speed for RuFact checks

Written 2026-12-21. Uzbek first, then Russian and English. Free plans only.

How this was made: nine read-only studies of the code and of outside options, then a draft, then five
checkers who tried to break the draft. Two checkers finished (both read the code line by line). Three did
not finish: outside facts (Tavily, Gemini, terms), measurement, and safety. So every limit or price of an
outside service below is marked "not rechecked" and must be read on the official page before it is used.

## 1. Short answer

- The verdict a user sees does not come from our trained models. It comes from one web search (Tavily) and
  one judge (Gemini), with rules in code on top. So accuracy is won in the search, the judge and the rules.
- A model that reads only the wording cannot tell true from false. Ours score 65% (English), 67% and 58%
  (Uzbek trial) and 81% (Russian, on a test that flatters it). More training will not fix that.
- The first job is measurement. Today a test costs search credits every time and the test set is small, so
  we cannot see whether a change helps.
- Small models are still useful for other jobs: scam wording, "is there anything to check", language.

## 2. Where we are (measured)

| What | Result |
| --- | --- |
| Full check, 26 easy claims that got an answer | 25 right, 1 unsure, 0 wrong; 3 more got no answer |
| Full check, 20 real Uzbek claims (UzFact) | 7 right, 12 unsure, 0 wrong, 1 no answer |
| English wording model, 1,016 unseen claims | 65.1% right; always saying "fake" gives 54.7% |
| Russian wording model, 157 outside texts | 80.9% right, but the test follows the source of the text |
| Uzbek wording trial, 999 unseen claims | 66.9% right; 41% of true claims called fake |
| Time for a full check | half under 2.7 s, 9 in 10 under 5.2 s |

The main Uzbek problem is "unsure", not "wrong". These sets are too small to show a 5-point change:
that needs about 190 to 470 claims compared in pairs.

### The new test set, part 1 (2026-12-21)

`data/eval/claims.v2.jsonl` has 250 facts in each language (50 general, 150 about Uzbekistan, 50 recent
news). The same facts are asked in Uzbek, Russian and English. Part 1 is 50 per language, asked with the real
services. Right answers out of all claims tried; "unsure" and "no answer" count as not right.

| Part 1 | Uzbek | Russian | English |
| --- | --- | --- | --- |
| Right | 28 of 50 (56%) | 46 of 50 (92%) | 45 of 50 (90%) |
| Wrong | 4 | 2 | 3 |

At 50 claims the Uzbek figure can be anywhere from 42% to 69%. Part 1 was then used to choose the rules below,
so it is not a fair test of them. The other 200 claims per language are.

| Way of judging the same 147 saved searches | Right | Wrong |
| --- | --- | --- |
| Main model (Gemini 3.5 Flash Lite) | 118 | 8 |
| Backup model alone (Gemini 3.1 Flash Lite) | 117 | 12 |
| Main model with a second look at "false" (Gemini Decision 2) | 115 | 1 |

(147, not 150: one claim was worded badly and will be asked again in all three languages.)

All 8 wrong answers were true claims called false: the judge took a similar but different event as proof.

Uzbek claims with a second search in Russian (49 claims, second look included, no new search credits: the
Russian searches were already saved):

| Uzbek, part 1 | Right | Wrong |
| --- | --- | --- |
| Uzbek search only (the code today) | 26 of 49 (53%) | 0 |
| Uzbek and Russian results together, always | 35 of 49 (71%) | 1 |
| Russian search only when the first check ends unsure or unanswered | 37 of 49 (76%) | 1 |

Limits of this estimate: the Russian wording was mine, not a translation made by the site; the second judge was
the backup model; six claims were asked twice because Google's server was overloaded; and part 1 was used to
find the idea. About half of the Uzbek claims (23 of 49) needed the second search, and each one is a search
credit. The free plan has 1,000 a month and the site alone may use up to 930
(30 source checks a day). Not built: it needs the
owner's decision.

## 3. What limits us (checked in the code)

Search
- The query is the first 600 characters of the raw text. Nothing picks the claim, strips links or hashtags,
  or tries another script or language.
- The judge gets no dates: not today's date, not the date of a source.
- Nothing is cached. The same viral post costs a credit every time.
- The budget is 30 source checks a day for site, chat and bot together. It is charged before the search and
  is not given back.

Judge
- One invalid field rejects the whole answer. There is one retry on the same search results. After two bad
  answers the user sees "check unavailable" and the credit is gone.
- A text can be REAL only if every character is inside a quoted claim. A greeting, a hashtag or a link
  makes it "unsure". Any text over about 1,920 characters can never be REAL.
- A short post with a line break and a hashtag is rejected whole, not just marked unsure.
- Nothing in code checks a "contradicted" verdict, and one contradicted claim makes the whole text FAKE.
- Up to 6 claims with long fields may not fit the 4,096-token answer limit. Not measured.

Speed
- For Russian and English the site waits for the wording model up to 8 s even after the source check is
  done. The model server sleeps after 15 idle minutes and needs about a minute to wake.
- The result of that model is not used once a source check completes.

Measurement
- 95 test claims, all single sentences of at most 97 characters. Nothing tests posts, filler or long text.
- No test run has kept the search results or the raw answers yet, so there is nothing to replay. The tool
  for it now exists (section 4); the first recording still costs one search credit per claim.
- Counters are written without waiting, so some can be lost. They hold no verdict, language or reason.

## 4. Done on 2026-12-21

| Change | Why | Proof |
| --- | --- | --- |
| A more exact date is not a contradiction, checked in code | The live site called "in April 2023" false because the source said "30 April 2023". The prompt rule alone did not hold | 12 new tests |
| Look-alike apostrophes, quote marks and dashes match | Uzbek text is typed with `o'`, sources print `o‘`, the model answers `oʻ`; one mark could lose the whole check | 4 new tests |
| The year rule accepts grouped digits | "1 500" in a source is the "1500" of a claim | 1 new test |
| The model is told its length limits; a bad warning sign is skipped | One long field lost the whole answer | 1 new test |
| The claim-file test runs with the unit tests | It existed but no script ran it | 4 tests now run |
| Record and replay in the test script | Every re-test paid for search again | 3 new tests |

All 518 unit tests pass. Not yet tested with the real services, and not pushed.

Later the same day:

| Change | Why | Proof |
| --- | --- | --- |
| Backup model for a check | The main model allows 500 requests a day; the backup has its own 500 | Same number of right answers on 147 saved searches; unit tests |
| Second look at "false" | See the table in section 2 | 8 wrong answers became 1; 3 right ones became "unsure" |
| The chat only explains RuFact | Owner's decision; facts belong to the check | `docs/AI_CHAT.md` |

Uzbek Wikipedia search was measured and left off: 29 of 49 right with it, 28 of 49 without.

## 5. Next steps, in order

### Step 0 — Measure (no change a user sees)

1. **Read the Gemini free limits** per minute and per day in AI Studio (owner). Every test below spends
   Gemini requests.
2. **Recorder with three modes** in `scripts/evaluate-claims.mjs` — built on 2026-12-21, not yet used with
   the real services:
   - `record --tape`: save the raw search results and each raw Gemini answer (failed attempts too);
   - `replay --judge`: replay saved search results into Gemini, 0 search credits;
   - `replay`: replay saved Gemini answers through the code rules, 0 calls of any kind.
   Still to do: save what later steps need (source dates, three chunks), which changes the search request;
   and a hash list in git. Tapes stay out of git (`data/eval/tapes/`).
3. **Reason codes** inside the parser (never sent to the browser): why an answer was rejected, why a text
   is "unsure". Count them per attempt.
4. **Uzbek test set v2**, about 300 claims: about 200 from UzFact by a fixed seed, about 100 dated news
   claims labelled by hand, the same claims in Cyrillic and the new Latin, and a part shaped like real
   posts (greeting, emoji, hashtag, link, 2 to 6 sentences, some over 1,920 characters).
5. **Release rule**: a prompt, rule or search change ships only after a paired replay shows that newly
   wrong answers do not outnumber newly fixed ones.

Cost: one credit per claim, once. 300 claims is about a third of a month. Spread it over the month, or
lower the daily cap for that month, because production alone may use about 930.

### Step 1 — Judge (0 search credits once Step 0 exists)

1. **Filler counts as covered**: greeting, hashtag, link, "share this", emoji. Browser and server must
   change together, or the browser rejects the answer. Includes the short-post branch.
2. **Keep what is valid after the retry**: retry first; only on the last attempt turn one bad claim into
   "not confirmed" instead of losing all claims.
3. **Numbers and dates, in shadow mode first**: extend the year rule to money, percent and day-month dates.
   Fire only when both sides can be read and the source states a different value. Needs Russian and
   English month tables (now in `lib/server/claim-dates.ts`).
4. **Today's date** given to the judge as a parameter (so recordings stay comparable).
5. **Second look at FAKE**, only if the measured flip rate is material and the Gemini limits allow it.
6. **Stronger judge for "unsure with the fact in the snippets"**: compare flash-lite thinking levels and
   `gemini-3.8-flash` on the replay set. Needs a thinking-level parameter and a larger answer limit.

### Step 2 — Search (each test costs credits)

1. **Focused query**: strip links, hashtags, emoji and forwarding lines, then take the most checkable
   sentence. The builder lives in `analysis-search.ts`; the chat keeps its own query.
2. **More evidence per credit**: 3 chunks instead of 2 (not rechecked). First split the snippet on Tavily's
   `[...]` joiner, or a quote across two chunks passes as one passage; raise the 1,500-character cut.
3. **Source dates** from Tavily (not rechecked), kept on the server.
4. **Uzbek query form**: test the typed script against the converted one.
5. **Second search** only when the first leaves every claim unconfirmed, and charged as a second unit.

### Step 3 — Speed and waste

1. **Stop waiting for the wording model** when a source check was asked for. Saves 8 s minus the source
   time (about 5 s) when the model server is asleep. Simpler option: do not call it at all then.
2. **Count repeats** with a keyed hash kept at most 24 hours. Decide on a cache only after the count.
3. **"Nothing to check" counter** (greeting only, link only). It only counts until the owner decides.

### Step 4 — Small models (Uzbek first)

1. **Do not switch the Uzbek wording check on as it is.** Fix the signs that fire on ordinary news: bare
   links, "tezkor xabar", "ulashing", "tezda", "aytishlaricha", "100%". Add a guard for quoted examples
   in official anti-fraud notices.
2. **Real Uzbek scam test set** from public warnings, personal data removed, test only.
3. **Then** run the signs inside the Vercel function, so the check does not wait for the sleeping server.
4. **Language detection**: add "other language" answers. Stop rule: no real Uzbek text may be lost,
   above all Uzbek typed in Cyrillic.
5. **Russian and English wording model**: keep as a style note with honest numbers, or stop calling it.
   Owner decision.

## 6. Limits per check (to keep the free plans safe)

| Per check | Today | Ceiling for this plan |
| --- | --- | --- |
| Search credits | 1 | 2, the second one charged to the daily budget |
| Gemini calls | 1, or 2 after a bad answer | 3 |
| Time | 26 s budget inside a 30 s route | unchanged |

A fallback model only after a 429 or a server error, never after a timeout: there is no time left. The second
look at "false" is one short request to a scoring model per false claim, within the same 26 s.

## 7. Not doing

- No more true/false training from wording alone, in any language.
- No large local model on the free model server: it has 512 MB and already uses about 232 MB.
- No switch-on of the v5 pipeline before two people review the source list.
- No refund of the daily unit after a call whose outcome is unknown: it would remove the cap exactly when
  the provider is failing.

## 8. Decisions needed from the owner

1. How many search credits a month may testing use?
2. May a result or search results be cached across users, and for how long? (Today: no, by design.)
3. May a "nothing to check" gate skip the search for Uzbek text? (Today Uzbek always goes to search.)
4. What should a long post say when every checked claim is supported? (Today: plain "unsure".)
5. Keep or retire the Russian and English wording model?
6. Send the permission email to Factchecknet.uz (the only real Uzbek fact-check archive).
7. Terms to read: Gemini free tier uses the text to improve Google products; Vercel Hobby and paid plans;
   LIAR and Taiga are research-only data. Not rechecked.

## 9. Protected files this plan would need

| Item | File | Needs approval |
| --- | --- | --- |
| Stop waiting for the wording model | `docs/SECURITY.md` (one sentence) | yes |
| Cache, "nothing to check" gate, counters | `docs/SECURITY.md` | yes |
| Any refund of a budget unit | `lib/server/rate-limit.ts` | yes |

Everything in Steps 0 and 1 stays outside the protected files.
