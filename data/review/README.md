# Material for human review

Draft evidence about organisations and legal amounts, and the procedure by which two people approve it.

Everything in this folder is a draft. No runtime code loads it, and nothing here gives a source or a fact authority. A
source counts only after two people record their review in `data/registry/**`. A fact counts only after two people approve
it in `data/facts/histories.json`. How the source check uses both is described in
[docs/VERIFICATION.md](../../docs/VERIFICATION.md).

| File | Content |
| --- | --- |
| `registry/<id>.json` | Evidence for one organisation: who links to its domain, what the site says about its owner, and the pages and dates read |
| `fact-drafts.json` | Draft amounts for the minimum wage, the base calculation amount (BHM) and the minimum old-age pension |

`not confirmed` means that the pages that were read do not say it. Do not fill it in from memory.

State on 2026-12-25: all 81 records in `data/registry` are unreviewed, 11 state bodies have an evidence file, and
`data/facts/histories.json` is empty. Who the two reviewers are is not decided yet; it was recommended on
13 December 2026 that one of them is a native speaker of Uzbek.

## Checklist for an organisation

Each reviewer does this alone, on the live pages, and then compares the result with the other reviewer.

1. Run `npm run review:registry` and find the organisation. To read the pages of a state body again, run
   `npm run review:registry -- --gather uz.lex`. Add `--page URL` for one more page of a registered official site (at most
   four pages in total) and `--save` to keep the result. A result with an unreadable page is not saved.
2. Open the address in `officialDomain.linkedFrom`. Does another official site really link to this domain? A
   `text-mention` is weaker than a link.
3. Open the organisation's own site. Is the quotation in `responsibleBody` still there, word for word?
4. Does that quotation name the body in the registry record? With `namesRegisteredBody: false`, someone else runs the
   site. Decide whether the registry record describes that correctly.
5. If `responsibleBody` is `not confirmed`, find a law, a decree or an official page that names the owner. A page title
   or a site name is not enough.
6. For a ministry, compare `taxId` with the state register of legal entities.
7. Check the topics in the registry record. Is this body responsible for each of them?
8. Check each Telegram channel separately. A link on the site shows the public name of the channel, not its numeric ID.
   `npm run review:registry -- --channel-id uz.cbu` asks Telegram for the ID, only for channels that the official site
   links. It needs `TELEGRAM_BOT_TOKEN` in the environment of that command and never prints it. The result is a proposal:
   both reviewers compare the public name with the official site before `telegram_peer_id` and `peer_id_verified_at` go
   into the YAML record.
9. Write the review in the YAML record under `review`:
   - `status: reviewed`, and both names in `reviewers`;
   - `reviewed_at` and `expires_at`. The review counts from the first day and stops on the second. No check date of a
     channel may be later than `reviewed_at`;
   - `evidence`: the pages you opened yourself, each with `url`, `retrieved_at` (not later than `reviewed_at`) and `note`.
10. Run `npm run build:registry`. It refuses an incomplete review. Then run `npm run test:unit -- sources`.

## Checklist for a fact

Do this for every entry in `versions`. The entry with the same position in `evidence` shows where to look.

1. Open `sourceUrl`. Is it the act in `act.number`, with the same signing date (`signed`) and entry into force
   (`inForce`)?
2. Go to the item in `evidence.item`. Is `quote` there, word for word?
3. Do `value` and `unit` match the quotation?
4. Read `effectiveDateQuote`. Does it apply to this amount? One act can start different amounts on different days.
5. Has the paragraph been changed or repealed? Look for “Oldingi tahrirga qarang” (“see the earlier edition”) and the note
   below the paragraph.
6. `validTo` is calculated, never quoted. Confirm that no other act changed the amount before the next entry.
7. For the last entry, search lex.uz for a later act. Open single documents only: on 13 December 2026 the site named no
   terms and no interface for automatic reading.
8. Answer every point in `notConfirmed`.
9. Set `checkedThrough` to the last day you checked and `expiresAt` to the day the review must be repeated.
10. Put both names in `reviewedBy`. Only then copy `history` to `data/facts/histories.json`, without `evidence` and
    `notConfirmed`.
11. Run `npm run test:unit -- sources`. It fails if a published record is incomplete or `uz.lex` was not reviewed first.

`provision` holds the name of the amount, the same in every entry. The item number is in `evidence.item`.

## How an approved fact is used

- A lex.uz record needs two approvals: the fact itself (`reviewedBy`) and the organisation `uz.lex` in
  `data/registry/national/uz.lex.yaml`. Review `uz.lex` first. `checkedThrough` must fall inside the review period of
  `uz.lex`: on or after `reviewed_at` and before `expires_at`.
- Quote acts from lex.uz only. The code also accepts an act on president.uz, but without asking for a registry review, so
  the second approval would be missing.
- The website, the bot and the API v2 use the same file, `data/facts/histories.json`, through
  `src/modules/verification/application/evidence/reviewed-facts.ts`. **An approved fact changes public answers from the
  next release.** While the file is empty, nothing changes.
- A record is used when the text contains one of its `aliases`, in either Uzbek script and with any ending, and names no
  other country. When two records match, neither is used. A record costs no search credit.
- The text is then checked against the act's own quotation: the amount in force on the day the text is about, and the one
  before it. The judge model compares them, and the quotation is shown as a source with a link to lex.uz.
- The record stops being used on the day in `expiresAt`. A later expiry of the `uz.lex` review does not stop it, because
  the code compares that review with `checkedThrough` and not with the current day. Set `expiresAt` no later than the
  `expires_at` of the `uz.lex` review.

## Where the gov.uz table is wrong

The table at <https://gov.uz/oz/advice/554/document/2099> was used only to find the acts. On 2026-12-22 it differed from
them:

| Table | Act on lex.uz |
| --- | --- |
| Stops at PF-91 (2025) | PF-115 of 23 June 2026 sets new amounts |
| Pension 918 000 from 1 August 2025 | PF-91: from 1 July 2025 |
| Wage 980 000 and BHM 330 000 in the row for 1 April 2023 | PF-45: from 1 May 2023. Only the pension starts on 1 April |
| No row for June 2022 | PF-138: wage 920 000 and BHM 300 000 from 1 June 2022 |
| PF-128 dated 30 April 2022, with wage 822 000 and BHM 270 000 | PF-128 is dated 29 April 2022 and sets neither amount |
| Pension 565 000 from 1 February 2021 under PQ-4938 | Not in the edition of PQ-4938 that was read. PF-6279 sets it from 1 September 2021 |
| Pension 446 680 from 1 February 2020 | PQ-4555: 466 680 |
