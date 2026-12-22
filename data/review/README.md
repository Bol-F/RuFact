# Material for human review

Everything in this folder is a draft. No runtime code loads it, and nothing here gives a source or a fact authority.
A source counts only after two people record their review in `data/registry/**`, and a fact only after two people
approve it in `data/facts/histories.json`.

| File | What it holds |
| --- | --- |
| `registry/<id>.json` | Evidence for one organization: who links to its domain, what the site says about its owner, and the pages and dates read |
| `fact-drafts.json` | Draft amounts for the minimum wage, the base calculation amount (BHM) and the minimum old-age pension |

`not confirmed` means the pages that were read do not say it. Do not fill it in from memory.

## Checklist for an organization

Each reviewer does this alone, on the live pages, and then compares the result with the other reviewer.

1. Run `npm run review:registry` and find the organization. To read the pages again, run
   `npm run review:registry -- --gather uz.lex`. Add `--save` to keep the result.
2. Open the address in `officialDomain.linkedFrom`. Does another official site really link to this domain?
   A `text-mention` is weaker than a link.
3. Open the organization's own site. Is the quotation in `responsibleBody` still there, word for word?
4. Does that quotation name the body in the registry record? With `namesRegisteredBody: false`, someone else runs the
   site. Decide whether the registry record describes that correctly.
5. If `responsibleBody` is `not confirmed`, find a law, a decree or an official page that names the owner. A page title
   or a site name is not enough.
6. For a ministry, compare `taxId` with the state register of legal entities.
7. Check the topics in the registry record. Is this body responsible for each of them?
8. Check each Telegram channel separately. A link on the site shows the handle, not the numeric channel ID. `npm run review:registry -- --channel-id uz.cbu` asks Telegram for it, only for handles the official site links (set `TELEGRAM_BOT_TOKEN` for that command; it is never printed). The result is a proposal: both reviewers compare the handle with the official site before it goes into the YAML.
9. Write the review in the YAML record: both names, `reviewed_at`, `expires_at`, and the evidence you opened yourself
   (`url`, `retrieved_at`, `note`). Then run `npm run build:registry`.

## Checklist for a fact

Do this for every entry in `versions`. The entry with the same position in `evidence` shows where to look.

1. Open `sourceUrl`. Is it the act in `act.number`, with the same signing date (`signed`) and entry into force (`inForce`)?
2. Go to the item in `evidence.item`. Is `quote` there, word for word?
3. Do `value` and `unit` match the quotation?
4. Read `effectiveDateQuote`. Does it apply to this amount? One act can start different amounts on different days.
5. Has the paragraph been changed or repealed? Look for “Oldingi tahrirga qarang” and the note below the paragraph.
6. `validTo` is calculated, never quoted. Confirm that no other act changed the amount before the next entry.
7. For the last entry, search lex.uz for a later act.
8. Answer every point in `notConfirmed`.
9. Set `checkedThrough` to the last day you checked and `expiresAt` to the day the review must be repeated.
10. Put both names in `reviewedBy`. Only then copy `history` to `data/facts/histories.json`, without `evidence` and
    `notConfirmed`.
11. Run `npm run test:verify`. It fails if a published record is incomplete or `uz.lex` was not reviewed first.

`provision` holds the name of the amount, the same in every entry. The item number is in `evidence.item`.

## How an approved fact is used

- A lex.uz record needs two approvals: the fact itself (`reviewedBy`) and the organization `uz.lex` in
  `data/registry/national/uz.lex.yaml`. Review `uz.lex` first. `checkedThrough` must not be earlier than its
  `reviewed_at`, and the record stops working when the review of `uz.lex` expires.
- The website, the bot and the v2 API all read `data/facts/histories.json` (`lib/server/evidence/reviewed-facts.ts`), so
  **an approved fact changes public answers from the next release**. While the file is empty, nothing changes.
- A record is used when the text contains one of its `aliases`, in either Uzbek script and with any ending, and names no
  other country. It costs no search credit.
- The text is then checked against the act's own quotation: the amount in force on the day the text is about, and the one
  before it. The model compares them, and the quotation is shown as a source with a link to lex.uz.
- The record stops being used on the day in `expiresAt`.

## Where the gov.uz table is wrong

The table at <https://gov.uz/oz/advice/554/document/2099> only pointed to the acts. On 2026-12-22 it differed from them:

| Table | Act on lex.uz |
| --- | --- |
| Stops at PF-91 (2025) | PF-115 of 23 June 2026 sets new amounts |
| Pension 918 000 from 1 August 2025 | PF-91: from 1 July 2025 |
| Wage 980 000 and BHM 330 000 in the row for 1 April 2023 | PF-45: from 1 May 2023. Only the pension starts on 1 April |
| No row for June 2022 | PF-138: wage 920 000 and BHM 300 000 from 1 June 2022 |
| PF-128 dated 30 April 2022, with wage 822 000 and BHM 270 000 | PF-128 is dated 29 April 2022 and sets neither amount |
| Pension 565 000 from 1 February 2021 under PQ-4938 | Not in the edition of PQ-4938 that was read. PF-6279 sets it from 1 September 2021 |
| Pension 446 680 from 1 February 2020 | PQ-4555: 466 680 |
