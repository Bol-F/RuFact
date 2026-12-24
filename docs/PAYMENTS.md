# Payments: voluntary support and paid plans

This document describes the two uses of Telegram Stars in RuFact, their settings, their transaction model, and the
procedures for activation, payment help, reconciliation and refunds. It is not legal, tax or financial advice.

Telegram Stars (`XTR`) are a unit inside Telegram for paying for digital goods in bots. All payments go through
[@RuFact_bot](https://t.me/RuFact_bot). There is no card form and no other provider.

## What is live and what is switched off

| Part | Default in the code | What happens while it is off |
| --- | --- | --- |
| Voluntary support in Stars | off: `SUPPORT_STARS_ENABLED=false` | `/support` shows that Stars are not available yet; `/donate` creates no invoice |
| Paid plans | off: `PLANS_ENABLED` is not set | `/plans` shows the table and takes no payment; everybody has the ordinary limits, without the cap of 3 checks a day |
| Telegram Wallet and TON | not implemented | nothing can switch it on |

- **Plans are not on sale until their settings are given.** `PLANS_ENABLED=true` alone is not enough; all conditions in
  [Settings](#settings) must hold.
- The repository does not record what a deployment has switched on. `GET /api/plan` returns `enabled` for the plans; the
  page `/support` and the bot command `/donate` show the state of the support.
- Confirmations of payments and refunds are processed even when both parts are off, so that a payment made just before a
  pause is not lost.

## What is offered

**Voluntary support** is a one-time payment of 5, 10 or 25 Stars (10 is selected) or a whole number from 1 to 10,000.
The upper bound is a safety limit of RuFact, not of Telegram. Support gives no plan, no priority and no better accuracy,
and the checks stay free without it. It needs no agreement to the privacy policy.

**Plans** last 30 days and are paid once. They do not renew by themselves, because a single payment is simpler and
safer. The prices were decided by the owner on 20 December 2026.

| Plan | Stars for 30 days | Source checks in a UTC day | Source checks in 5 minutes |
| --- | --- | --- | --- |
| Free | 0 | 3 | 5 |
| Plus | 50 | 15 | 10 |
| Pro | 100 | 50 | 20 |
| Ultra | 250 | 150 | 40 |

- Buying needs a sign-in with Telegram and the agreement to the privacy policy. The plan belongs to the Telegram account
  and works on the website and in the bot.
- The same plan bought again starts when the current period ends.
- A higher plan starts at once with its own 30 days. The remaining days of the lower plan are lost.
- A lower plan is refused while a higher one is active, when the invoice is requested and again at the checkout. If both
  invoices had been approved before that, the payment for the lower plan extends the higher one in proportion to its
  price.
- A refund takes back only the part of the refunded period that is not used yet. Periods paid for after it stay whole and
  begin that much earlier. Refunding a period that is already over changes nothing.
- After an upgrade, refunding the lower plan changes nothing, and refunding the higher one does not restore the lower.

## Components

| Path | Content |
| --- | --- |
| `src/app/support/page.tsx`, `src/app/plans/page.tsx` | the two pages |
| `src/app/api/support/stars/route.ts`, `src/app/api/plan/route.ts` | invoice for support; table, own plan and invoice for plans ([API.md](API.md)) |
| `src/app/api/telegram/webhook/route.ts` | receives checkouts, confirmations and refunds ([TELEGRAM.md](TELEGRAM.md)) |
| `src/modules/billing/domain/` | amounts, plan table, payload formats, retention periods |
| `src/modules/billing/application/` | `support-service.ts` and `plan-service.ts`: the steps of a payment |
| `src/modules/billing/infrastructure/` | Redis stores with their Lua scripts; payment requests to the Bot API |
| `src/modules/billing/server/` | settings, HTTP handling, limits, and `plan-gate.ts`, which applies a plan to a check |
| `scripts/check-support-store.mjs`, `scripts/verify-plan-scripts.mjs` with `scripts/verify-plan-lua.py` | checks of the Lua scripts |

Support and plans share the bot and the transport, but no records. The prefix of the invoice payload decides which part
handles an event: `rufact_support_v1:` or `rufact_plan_v1:`, followed by a random reference of 192 bits.

## Settings

All settings are server-only. Never give them the prefix `NEXT_PUBLIC_`.

| Variable | Default | Meaning |
| --- | --- | --- |
| `SUPPORT_STARS_ENABLED` | `false` | only `true` offers support in Stars |
| `SUPPORT_CONTACT_URL` | empty | public HTTPS address of the payment help, without port or credentials; required for support and for plans |
| `SUPPORT_RATE_LIMIT_MAX`, `SUPPORT_RATE_LIMIT_WINDOW_SECONDS` | 5, 600 | invoices for one address or, in the bot, one Telegram account in the window |
| `SUPPORT_DAILY_LIMIT` | 100 | invoices in a UTC day, separately for the support page, the plans and the bot; 0 does not switch it off |
| `SUPPORT_WALLET_ENABLED` | `false` | reserved; does nothing |
| `PLANS_ENABLED` | not set | only `true` offers plans |
| `PAID_DAILY_MAX_REQUESTS` | 0 | daily pool of source checks for all holders of plans, 1–100,000; without it plans cannot be sold |

| Also required | Support | Plans |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | yes | yes |
| Redis credentials with write access; there is no fallback in memory | yes, a public HTTPS address | yes |
| `SUPPORT_CONTACT_URL`, a valid address | yes | yes |
| `RATE_LIMIT_HASH_SECRET`, at least 32 characters | yes | yes |
| `SESSION_SECRET`, at least 32 characters | no | yes |
| `TELEGRAM_BOT_USERNAME` | no | yes, for the sign-in button |

If one of the required settings is missing or invalid, plans are switched off completely: nothing is sold, and plans that
are already paid are not applied to checks. So do not remove one while people hold plans. The variables of the whole
project are in [OPERATIONS.md](OPERATIONS.md).

## How a payment works

1. The page or the bot asks for an invoice. The server takes the price from its own table, never from the browser, and
   stores a transaction in Redis before it calls Telegram.
2. `createInvoiceLink` creates an invoice in `XTR` with exactly one price, an empty `provider_token`, and no tips,
   subscription or shipping. The server accepts only an answer of the form `https://t.me/$…`.
3. The person opens the link and confirms in Telegram. Telegram sends `pre_checkout_query`.
4. One atomic Lua script checks the reference, amount, currency, age and payer and binds the transaction to this payer
   and query. Only then the bot answers `answerPreCheckoutQuery` with approval.
5. Telegram sends `successful_payment`. Another atomic script stores the receipt and an index of the charge ID, so a
   repeated confirmation changes nothing. If the refund of this charge was processed first, the receipt is stored as paid
   and refunded, and no plan starts.
6. Support: the bot sends a thank-you. Plans: the plan starts, and the bot sends a notice.

The browser never confirms a payment. The page says that the invoice is ready, not that it is paid; changing the amount
removes the old link. An invoice from the support page belongs to the first valid payer; one from the bot or for a plan
belongs to one Telegram account from the start. An invoice is for one payment: after a cancelled checkout, create a new
one.

### States

| State | Support: kept for | Plans: kept for | Content |
| --- | --- | --- | --- |
| Pending | 24 hours, usable for 15 minutes | 24 hours, usable for 15 minutes | reference, amount or plan, language; for the bot and plans, the payer |
| Approved | 90 days | 400 days | also the payer's Telegram ID, the ID of the checkout query, the time |
| Paid | 90 days from the first receipt | 400 days | also the charge ID and the time of payment; the query ID is removed |
| Refunded | not recorded | the rest of the 400 days | a mark on the receipt |

A repeated confirmation does not extend these periods. The numbers are in `src/modules/billing/domain/retention.ts`, and
the privacy page uses the same ones.

## What is stored

- Redis keys contain the namespace, the word `support` or `plans`, and a hash of the numeric bot ID. A new token for the
  same bot is therefore safe. **Another bot, another `RATE_LIMIT_NAMESPACE` or another database separates the records
  from their payments.**
- A key is `<namespace>:support:<bot>:` or `<namespace>:plans:<bot>:` and then `transaction:<reference>` (the receipt),
  `charge:<SHA-256 of the charge ID>` (holds the reference, or the mark of an early refund) or, for plans,
  `entitlement:<Telegram ID>` (the active plan). `<bot>` is the first 16 hexadecimal characters of the SHA-256 of the bot
  ID. The records keep Telegram IDs as text, because Lua could round a large number.
- The record of an active plan holds the plan, its price, its end, the last charge ID, and for each paid period the
  reference, length and end. It expires one day after the end.
- A refund for a plan whose payment is not confirmed yet leaves a mark under the charge ID for 2 days: the Telegram ID and
  the time of the refund. Telegram keeps an update for at most 24 hours, so the mark outlives every late confirmation.
- Counters of plan use live for 10 minutes or 2 days.
- Not stored: names, usernames, cards, addresses, e-mail addresses, phone numbers and texts. The second charge ID in the
  event, that of the payment provider, is not kept. Nothing about payments is stored in the browser, and no payment data
  is written to logs.
- `/forget` and deleting the account do not erase receipts, because they are needed for refunds and disputes.
- Redis is not a financial archive. Whether 90 and 400 days satisfy the duty to keep records is a question for a local
  adviser.

## How a plan is applied to a check

`src/modules/billing/server/plan-gate.ts` counts a check of a plan holder in this order: the 5-minute window of the
Telegram account, its day, and then the common pool `PAID_DAILY_MAX_REQUESTS`. A check refused by the first two takes
nothing from the pool. A check that needs a second search takes one more from the pool.

- The pool is separate from the free daily budget, so paid use does not take the checks of free visitors. The monthly
  ceiling of search credits, `INTERNET_MONTHLY_MAX_CREDITS` (950), applies to both.
- If Redis cannot say whether a plan is active, the person is treated as a free visitor.
- The free limit of 3 checks a day (`FREE_DAILY_CHECKS`) applies only while plans are on sale: per address on the
  website and per Telegram account in the bot. If this counter fails, the check is refused. The page always shows 3,
  even if the variable differs.

## Limits on invoices

- 5 invoices in 600 seconds for one address, where the support page and the plans share the counter, or for one Telegram
  account in the bot.
- 100 invoices in a UTC day for each of the support page, the plans and the bot, so that one of them cannot block the
  others.
- One Telegram account gets at most a tenth of the day of the plans and of the bot: 10 of 100.
- Separate daily caps also apply: 20 for one account from plans and 15 for one sign-in; 20 for one address on the
  support page.
- A request is validated before it is counted, so a broken one takes nothing. A valid one counts even if Telegram then
  fails.
- After 20 refused checkouts in a UTC day the bot refuses the payer without asking the database. Approved payments never
  count. A refusal is counted after the payer has the answer.
- If Redis fails, no invoice is created.

Remaining risks: five addresses can use up the day of the support page, and ten Telegram accounts that of the plans or
of the bot. Five requests from a shared address block invoices there for up to 10 minutes. A stolen sign-in can spend
the share of its owner until that sign-in is ended. Invoices that already exist can still be paid. These limits do not
stop a distributed attack; the firewall of the platform stays necessary ([SECURITY.md](SECURITY.md)).

## Retries and failures

Telegram waits at most 10 seconds for the answer to a checkout, delivery and cold start included. Each Redis request may
take 2.5 seconds and `answerPreCheckoutQuery` 3 seconds. A checkout needs one of each before Telegram has the answer, so
at most 5.5 seconds, whether it is approved or refused; the counting of a refusal comes later. `createInvoiceLink` and
messages may take 5 seconds. The code repeats none of these requests by itself. The 5.5 seconds are calculated from the
timeouts; the real delay of a checkout has not been measured.

| Situation | Behaviour |
| --- | --- |
| Redis fails at the checkout | the payment is refused; nothing is charged |
| Redis fails at the confirmation | 503; Telegram repeats the update |
| The same confirmation arrives again, also after a refund or the end of the plan | 200; no second receipt, plan or extension |
| The thank-you cannot be sent | 503 and another attempt; a lease of 30 seconds prevents parallel ones. After a crash it can arrive twice |
| The notice about a plan cannot be sent | ignored; the plan is active |
| The person has blocked the bot | the payment is complete without a message |
| A valid confirmation has no matching transaction, or another amount or payer | 503 each time, for up to 24 hours; an operator reconciles it, see below |
| A malformed payment event | acknowledged without credit |
| `refunded_payment` for a plan | the unused part of its period is taken back, also while sales are off |
| `refunded_payment` for a plan arrives before the first accepted confirmation | the charge is marked for 2 days; the confirmation then gets 200, stores a refunded receipt and grants nothing |
| `refunded_payment` for support | nothing changes |

Whether a refund can really overtake its confirmation was checked on 25 December 2026. Telegram's
[documentation](https://core.telegram.org/bots/api#update) says that updates of a webhook can get out of order and promises
nothing about payments. The published [source of its server](https://github.com/tdlib/telegram-bot-api) sends the messages of
one chat one after another, so there the refund waits for the confirmation. The case has not been seen; the mark is a
precaution, because the source is not a promise.

An unmatched confirmation blocks later messages of that chat for up to 24 hours. Never mark it as paid by hand, never
clear the queue or Redis, and never change the namespace to make the error go away.

## Threat model

| Threat | Protection |
| --- | --- |
| Forged payment event | the webhook secret is compared in constant time before the body is read |
| Repeated event | atomic scripts and the unique index of the charge ID |
| Changed price or plan | the browser sends only the amount of support or the name of a plan; the server checks it against its table, and the checkout checks it again |
| Plan for somebody else's account | the Telegram ID comes only from the signed session or the webhook; chat and payer must be the same person |
| Forged session | HMAC signature with `SESSION_SECRET`; a sign-in can be ended on the server |
| Shared or stolen session | limits per Telegram account; "sign out everywhere" |
| Request from another website | the `Origin` header must match exactly; only JSON with a small body is accepted |
| Refund after use | `refunded_payment` takes back the unused part of the period |
| Redis failure | no invoice, no approval; plan holders fall back to the free level |
| Paid use exhausts the free service | separate pools and a common monthly ceiling |
| Leak of payment data | few fields, limited retention, no payment data in logs, no public endpoint for receipts or refunds |

## Before voluntary support is switched on

The owner completes these steps in this order.

1. Review the [Telegram Stars guide](https://core.telegram.org/bots/payments-stars), the terms and the eligibility of
   the bot, and the rules on age, region, tax, privacy and consumer rights, including those of Uzbekistan. Ask a local
   adviser where needed. Check also that the plans of the hosting services allow payments: Vercel's free plan was only for
   non-commercial use on 13 December 2026 ([OPERATIONS.md](OPERATIONS.md#free-plan-limits)).
2. Set `SUPPORT_CONTACT_URL` to a contact that somebody reads, not to a public issue thread, and decide the refund
   policy. Check that `/paysupport` leads there.
3. Check the production Redis: durable storage, no eviction of keys, backup, restricted access, and separate namespaces
   for the environments. Do not change the namespace while payments are open. Replace every credential that was ever
   exposed.
4. Run the tests below. Then test in Telegram's separate test environment with an isolated Redis: Lua, invoice, delay of
   the checkout with a cold start, confirmation, cancellation, expiry, wrong payer, repeated events and refund. The
   adapter works only with the normal Bot API, so this needs a separately reviewed test adapter, which is not
   implemented.
5. With the owner's permission, deploy with both parts switched off, and check the pages in three languages on a phone
   and a computer.
6. Run `npm run telegram:setup -- register` and `npm run telegram:setup -- status`, and check the commands in the bot.
7. With a separate approval of the owner, set `SUPPORT_STARS_ENABLED=true` in the intended environment only, deploy
   again and watch the first payments. Nobody makes a real test payment without the consent of the person who pays.
8. To pause, set `SUPPORT_STARS_ENABLED=false` and deploy. Keep the bot credentials, the webhook, Redis and the
   receipts, and do not go back to a version whose webhook ignores payment events.

## Before plans are sold

The same steps apply, with `PLANS_ENABLED`. These points are open in addition:

- **Terms.** `/terms` in the bot covers only voluntary support. The terms of the plans (period, no renewal, refunds) are
  not written.
- **Search credits.** The free Tavily plan gives 1,000 credits a month, about 33 checks a day for everybody together.
  The pool must fit the credits that are really bought. When it is empty, a person who has paid is told that the checks
  are used up.
- **Costs.** The prices have not been compared with the price of search credits or with the payout rate of Stars. It is
  not shown that the plans cover their costs. The free limits of Gemini are visible only in AI Studio; check them before
  the start.
- **Shared daily requests.** On the website the checks and chat questions of one account share 200 requests a day. An
  Ultra holder who asks many questions cannot reach 150 checks; later requests count for the address, and the plan is
  not applied to them.
- **Database.** By an estimate of 24 December 2026, 150 Ultra checks in the bot cost 7,100 to 8,300 Redis commands a
  day, and up to 11,400 with 100 chat questions. The free database allows about 16,100 a day for the whole site, so it
  cannot carry two such people. The estimate uses command counts measured on that day with a substitute database on one
  server.
- **Free checks per address.** People behind one address share the 3 free checks, and signing in does not give new ones.
- **Sales control.** Not implemented: stopping sales near the monthly ceiling, and a maximum number of holders. The
  operator must watch both. Automatic renewal, gifts and promotional codes are not implemented either.

To stop sales, set `PLANS_ENABLED=false` and deploy. Refunds and late confirmations are still processed, but plans that
are already paid are no longer applied to checks.

## Payment help, reconciliation and refunds

Telegram requires a bot that takes payments to answer `/paysupport`, and its operator [handles
disputes](https://core.telegram.org/bots/payments-stars#q-how-are-disputes-handled). The repository has no endpoint,
script or page that issues refunds.

1. Talk to the person in a private channel. Ask only for what identifies the payment, such as its time and amount. Never
   ask for card data, passwords or tokens, and never let IDs appear in a public place.
2. An authorised operator compares the Stars transaction history of the bot in Telegram with the receipt in Redis.
   Telegram's history decides whether a payment took place. Never invent a missing receipt. For a plan, also check
   how much of the paid period is used: a refund returns all Stars but takes back only the unused days (see
   [What is offered](#what-is-offered)).
3. If a refund is justified, the operator calls
   [`refundStarPayment`](https://core.telegram.org/bots/api#refundstarpayment) from a trusted server, with the same bot,
   the `user_id` and the `telegram_payment_charge_id`.
4. Check the answer of Telegram before telling the person that the refund was made, and keep a private record of the
   decision.

After a refund for a plan Telegram sends `refunded_payment`, and the unused days are taken back by themselves. A refund of voluntary
support leaves the receipt in Redis unchanged, so the operator's own record is the only one.

## Monitoring

Watch the share of 503 answers of `/api/support/stars`, `/api/plan` and the webhook, the pending updates from
`npm run telegram:setup -- status`, and the availability, eviction and backup of Redis. A growing queue can mean an
unmatched payment.

## Redis diagnostic

The mocked tests do not run Lua. This command tests the production scripts of voluntary support in a real Upstash
database:

```bash
npm run check:support
npm run check:support -- --live-redis
```

- The first form changes nothing and prints `"status":"skipped"`. Only `--live-redis` connects to the database of
  `.env.local`, which must be an `https://*.upstash.io` address. Use a separate staging database if there is one.
- It creates three artificial records under a random namespace with a lifetime of at most 5 minutes, and deletes exactly
  its five keys.
- It checks approval, large Telegram IDs, wrong amounts and payers, repeated events and leases. It never calls Telegram.
- It prints only the status, the number of checks, the result of the cleanup and the class of an error. An incomplete
  cleanup is a failure.
- It says nothing about another database, the production secrets, a real checkout, a refund or the 10-second deadline.

There is no such diagnostic for the scripts of the plans. One command runs them in a substitute database, `fakeredis`:

```bash
npm run test:plan-scripts
```

- It is a part of `npm run check`, so GitHub runs it for each pull request and each push to `main`.
- It needs `uv`. The first run downloads `fakeredis`; `scripts/verify-plan-lua.py.lock` fixes the versions and hashes.
- It says nothing about a real Redis or Upstash.

## Tests

```bash
npm run test:unit -- billing telegram/support-telegram tooling/support-store-diagnostic platform/daily-limits
npm run test:plan-scripts
npm run test:e2e -- tests/e2e/support.spec.ts
```

The unit tests replace Redis and Telegram and do not run Lua; `test:plan-scripts` does for the plans. The browser tests
force both support flags to `false`. The tests of the enabled page use invented credentials, answer every payment request
themselves, and need a port on which no other server runs:

```bash
SUPPORT_STARS_E2E=1 PLAYWRIGHT_PORT=3013 npm run test:e2e -- tests/e2e/support.spec.ts
```

In PowerShell, set `$env:SUPPORT_STARS_E2E` and `$env:PLAYWRIGHT_PORT` before the command and remove them afterwards.
Never run these tests against production. No browser test covers the purchase of a plan from start to end.

## Why Wallet and TON are not available

Stars are a unit of Telegram, not a cryptocurrency, and a payment in Stars is not a payment in TON. Wallet Pay would be
a separate provider. `SUPPORT_WALLET_ENABLED` is reserved and cannot activate anything: the project has no wallet
address, key, signature or deposit. An integration would need its own design and security review, the approval of the
owner, the acceptance by the provider, a review of the law of Uzbekistan and of the rules on money laundering,
identification, tax, privacy and refunds, a check of webhook signatures, its own storage and its own tests.
