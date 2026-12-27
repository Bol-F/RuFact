# Security

This document describes how RuFact protects its visitors, its data and its limited free service plans. It is also the
reference for every request limit in the code: what a request costs, how much is allowed, and why.

The last full audit is from 5 October 2026. A review on 22 December 2026 covered the changes to the checking engine. It
found no way past the visitor, daily or monthly limits, and the five faults it found were fixed. That review did not cover
the live services, the deployment settings, Semgrep or CodeQL.

## Trust boundaries

```text
browser ── POST /api/analyze ──┬─> Tavily (search) ─> Gemini (judgement)
        │                      ├─> tables of the Central Bank and the statistics office
        │                      └─> ML service, only when no source check is asked for
        ├─ POST /api/chat ───────> Gemini, without a web search
        ├─ POST /api/extract        the file is read in memory and never stored
        └─ account, plans, support ─> Redis, Telegram Bot API
Telegram ─ POST /api/telegram/webhook ─> the same checking engine, chat and payments
```

| Party | Trust | What enforces it |
| --- | --- | --- |
| Browser | None: every field, header and cookie is checked on the server | Origin, agreement, limits, size, strict types |
| Telegram | Only with the webhook secret, or for data that Telegram signed | Constant-time comparison, HMAC-SHA256 |
| ML service | Accepts predictions only from the Next.js server | A one-time service token for each request |
| Tavily, Gemini, web pages | Their answers are untrusted data | Size limits, strict schema, checks in code |
| Redis (Upstash) | Trusted to store data, not to read it | Encryption and hashed names for records about people |

- Keys and tokens exist only on the server. No setting has the prefix `NEXT_PUBLIC_`, which would make it public. Most
  server entry points import `server-only`, so a build fails if browser code imports them. CORS (permission for other sites
  to call the API) is not enabled.
- Text leaves the browser only when the person starts a check, sends a question or uploads a file.

## Identity and sessions

The only way to sign in is Telegram. There is no password.

1. The website opens the bot with a one-time code that this browser created. The bot answers with a sign-in button.
2. Telegram returns signed data. The server checks the HMAC-SHA256 signature, accepts only the known fields, and refuses
   data older than 10 minutes.
3. If the returned code matches the one from this browser (valid for 10 minutes), the sign-in completes. Otherwise the page
   shows the account and asks for confirmation. A link from somebody else cannot silently change the account.
4. The server sets its own signed cookie and ends the sign-in that this browser had before.

| Cookie | Content | Lifetime | Attributes |
| --- | --- | --- | --- |
| `rufact_session` | Telegram ID, expiry, time and number of the sign-in, HMAC under `SESSION_SECRET` | 400 days, renewed on the account page | HttpOnly, SameSite=Lax, Secure in production |
| `rufact_admin` | Admin ID, expiry, random number, signature under a separate key | 12 hours | HttpOnly, SameSite=Strict, Secure in production |
| `rufact_agreed`, `rufact_visits` | Version of the privacy policy; no secret | 365 days | SameSite=Lax, readable by the page |

- **The cookie never carries a plan or a role.** The server looks both up for each request.
- **A sign-in can be ended.** Signing out stores a hash of its number for 400 days, also for people who did not agree to the
  policy. Every server check of a sign-in asks for it, so a copied cookie stops working. The same signed data gives the same
  number and cannot revive it.
- **A silent database means "unknown".** The answer is `503`, never "signed in" or "signed out". Two exceptions: checks,
  questions and uploads count for the address, and `GET /api/plan` returns only the public table. If the database is silent
  during sign-out, the browser loses its cookie, but copies of it stay valid.
- **Sensitive actions need a confirmation by Telegram** that is at most 10 minutes old: signing out everywhere else and
  deleting the account. Without it the server answers `401 confirm` from the signature alone.
- **Signatures are checked before anything is counted.** Invented sign-ins and cookies cost no database command.
- All copies of a cookie in the earlier `v1` form count as one sign-in and never as freshly confirmed.

## Request limits

Two things are scarce: provider quota and the database allowance. The free Upstash plan gives 500,000 commands and 10 GB of
traffic a month for the whole site ([checked on 24 December 2026](https://upstash.com/docs/redis/overall/billing)). A script
costs one command and one more for each `redis.call` in it. When the allowance is used up, checks, sign-in, plans and
history stop until the month ends. A day's share is 16,129 commands.

A limit per minute does not protect that allowance, because it starts again 1,440 times a day. Without daily limits one
address could use up the month in three days, or in three hours with a thousand simultaneous requests a minute. Every public
path to the database therefore has a daily limit as well.

### Limits per time window

The code is `src/platform/rate-limit.ts`. The settings are described in [OPERATIONS.md](OPERATIONS.md). A plan holder has a
different window for web checks; see [PAYMENTS.md](PAYMENTS.md).

| Requests | Counted for | Default | Setting |
| --- | --- | --- | --- |
| Checks and chat questions together | address | 10 in 60 s | `RATE_LIMIT_MAX_REQUESTS`, `RATE_LIMIT_WINDOW_SECONDS` |
| File uploads | address | 4 in 60 s | `EXTRACT_RATE_LIMIT_MAX_REQUESTS`, `EXTRACT_RATE_LIMIT_WINDOW_SECONDS` |
| Checks that search the web | address or Telegram account | 5 in 300 s | `INTERNET_RATE_LIMIT_MAX_REQUESTS`, `INTERNET_RATE_LIMIT_WINDOW_SECONDS` |
| Chat questions that need the model | address or Telegram account | 5 in 300 s | `CHAT_RATE_LIMIT_MAX_REQUESTS`, `CHAT_RATE_LIMIT_WINDOW_SECONDS` |
| Messages to the bot; sign-ins | Telegram account | 10 in 60 s each | fixed |
| Invoices | address or Telegram account | 5 in 600 s | `SUPPORT_RATE_LIMIT_MAX`, `SUPPORT_RATE_LIMIT_WINDOW_SECONDS` |
| Requests to the admin panel | admin | 120 a minute | fixed |
| Fetching a stored v2 result (route off) | address | 30 in 60 s | `VERIFY_RESULT_RATE_LIMIT_MAX`, `VERIFY_RESULT_RATE_LIMIT_WINDOW` |

### Daily limits of a signed-in account

The numbers are in `src/modules/account/server/account-limits.ts`. A day is a UTC day and ends at 05:00 in Tashkent. The
share of one sign-in is part of the account's limit, not an addition to it.

| Requests | Per account | One sign-in | Commands per request | Price in the sum | Most commands a day |
| --- | --- | --- | --- | --- | --- |
| `POST /api/analyze` and `POST /api/chat` together | 200 | 200 | 6–17, with a search up to 42 | 18 | 3,600 |
| `POST /api/extract` | 150 | 150 | 7 | 7 | 1,050 |
| `GET /api/plan` | 100 | 80 | 3 | 3 | 300 |
| `POST /api/plan`: invoice for a plan | 20 | 15 | up to 17 | 8 | 160 |
| `GET /api/history` | 100 | 80 | 8 while the history is empty, then 6 | 8 | 800, up to 106 MB |
| `POST /api/history`: save, switch on | 220 | 220 | 10–13 | 11 | 2,420, up to 18 MB |
| `POST /api/history`: remove, switch off | 100 | 80 | 3–4, switching off 7–11 | 11 | 1,100 |
| `GET /api/account` | 60 | 40 | 5; 7 when only the browser agreed | 5 | 300 |
| `POST /api/agreement`: agree | 10 | 8 | 9–17 | 17 | 170 |
| `POST /api/agreement`: withdraw; `POST /api/account`: end sign-ins, delete | 30 | 20 | 7–17 | 14 | 420 |
| `POST /api/visit` | 50 | 50 | 10–11 for a new visit, 5 for a repeated one | 11 | 550 |
| `POST /api/auth/telegram` | 10, an admin 40 | 5 with the same signed data | 8–10 without the agreement, 17–23 with it | 23 | 230 |

The price is the cost per request that the sum uses for a whole day at the limit. A single request can cost more, but other
limits stop most of the expensive ones: for example, the whole site has 30 free searches a day.

| Part of the sum for one account | Calculation | Commands a day |
| --- | --- | --- |
| Requests in the table above | sum of the last column | 11,100 |
| Own requests of fresh sign-ins | 2 sides of UTC midnight × 10 sign-ins × (6 × 8 + 8 × 5 + 5 × 14) | 3,160, up to 160 MB |
| Recorded actions | 200 actions × 4 commands (a single one costs up to 5) | 800 |
| **Total** | | **15,060** |

This is about 15,100 commands and at most 295 MB a day for one account: 3 % of the month's commands and of its traffic. The
test `tests/unit/account/account-limits.test.mjs` repeats the sum and fails above 15,500 commands.

- The sum is for one server and the longest texts. Each further server adds a few commands per row, however many requests
  reach it. Measured on 24 December 2026: 8,000 simultaneous `GET /api/plan` requests from 100 sign-ins cost 103 commands on
  one server and 181 on forty; 8,000 sign-outs with one cookie cost 4 and 43. Recorded actions are the exception: each
  server counts them by itself.
- The limits are far above normal use. The highest plan has 150 checks a day, the site saves each check and each answer
  once, and a visit starts at most twice an hour.

### Daily limits of the bot and of addresses

These requests need no website account. The numbers are in `src/platform/rate-limit.ts`,
`src/modules/telegram/server/daily-messages.ts` and `src/modules/holidays/server/holidays.ts`.

| Requests | Counted for | Per UTC day | Commands per request | Most commands a day |
| --- | --- | --- | --- | --- |
| `POST /api/analyze` and `POST /api/chat` together | address; the account when signed in | 200 | 5–16, with a search up to 41 | about 3,400 |
| `POST /api/extract` | address; the account when signed in | 150 | 6 | about 900 |
| `GET /api/v2/check/{id}` (route off) | address | 200 | not measured yet | not measured yet |
| Invoice on the support page | address, also when signed in | 20 | 8–11 | about 170 |
| Message to the bot | Telegram account | 100, plus the plan's daily checks | 22–32, with a search up to 61 | about 3,900 without a plan |
| `/stop` and `/forget` after the messages are used up | Telegram account | 10 | 22–27 | about 270 |
| Refused payment of an old invoice | Telegram account | 20 | 3 | about 60 |
| `/holidays.json` past the stored copy | everybody together | 1,000 | 2 | about 2,000 |

Measured on 24 December 2026 on the real routes with a fake database: one day of requests in a row on one server. Each
further server adds one to three commands per row. The test is `tests/unit/platform/daily-limits.test.mjs`.

- **What the fullest honest day needs.** By the project's own estimate, the busiest person in the bot sends 67 messages a
  day. A busy shared address, such as a school or a mobile operator, sends about 170 checks and questions and 30 files. The
  limits of 100, 200 and 150 are above these numbers, and whoever signs in gets a day of their own.
- **What one person can use up.** One person without a plan who uses the bot, an address and an account without a pause
  costs about 24,000 commands a day (15,060 for the account, 4,470 for the address, 4,230 for the bot), or 26,000 with
  `/holidays.json`. The month's allowance then lasts almost three weeks. The bot alone, one address alone or one account
  alone cannot use it up within a month.

### How the daily limits work

- **A refusal costs no database command.** The count is in the database and shared by all servers, under an HMAC of the
  account or address. Each server also remembers whose day is used up (`src/platform/daily-limit.ts`).
- A server has one question about a key on its way at a time. Requests that arrive meanwhile are counted together by one
  command, so a burst does not ask up to the whole limit on every server. A question without an answer counts in the
  server's memory, because the database may have run the command.
- `limitVisitor` (`src/modules/account/server/visitor-limits.ts`) counts checks, questions and files for the account of a
  valid sign-in, otherwise for the address. An ended or unconfirmed sign-in, and an account whose day is used up, count for
  the address, without a plan and without a record. An IPv6 address is counted by its first 64 bits, because one connection
  has at least 2^64 addresses.
- **A stolen cookie cannot stop its owner from ending it.** In the first 10 minutes after a confirmation by Telegram, each
  sign-in has its own 6 requests for the history, 8 for the account page and 5 for protection
  (`CONFIRMED_REQUESTS_PER_SIGN_IN`). No other sign-in can use them. An ended sign-in uses up nothing of its owner's day.
- Deleting and protecting are counted apart from saving. Signing out is never counted. On a used-up day `GET /api/plan`
  still returns the public table with `currentKnown: false`, and signing out and deleting the history keep working.
- On a used-up day the bot still answers `/paysupport`, `/terms`, `/privacy` and `/login`, deletes with `/stop` and
  `/forget`, and takes payments. While plans are on sale it looks every five minutes for a new plan, at most 290 commands a
  day. An album of photos is one message, and every repeated delivery is counted.
- Approved payments are never counted or limited. After 20 refusals in a day a payer is refused without a question to the
  database. Trouble with this counter never changes the answer to a payment.
- `/holidays.json` comes from the CDN, but a request with `Content-Type: multipart/form-data` passes the stored copy
  (checked on the live site on 24 December 2026). The site itself needs up to 288 reads a day and one after each change. A
  server also reads the list at most 10 times a minute.
- **Rule for new code.** Every new path to the database needs such a limit: `refusedToday` for an address, `countMessage` in
  the bot, and `currentSession(cookie, kind)` with a named kind for an account. A question without a kind is limited only by
  the server's memory: 1,000 a day for a sign-in and 3,000 for an account.

### Budgets for search and Gemini

| Budget | Default | Setting | Behaviour |
| --- | --- | --- | --- |
| Searches of free checks, site and bot together | 30 a day | `INTERNET_DAILY_MAX_REQUESTS` | Stays near Tavily's free plan of 1,000 credits a month |
| All searches: free, paid and second | 950 credits a month | `INTERNET_MONTHLY_MAX_CREDITS` | `0` or a value that is not a number stops every search |
| Searches of plan holders | 0, so plans cannot be sold | `PAID_DAILY_MAX_REQUESTS` | A separate daily pool; see [PAYMENTS.md](PAYMENTS.md) |
| Chat questions, site and bot together | 100 a day | `CHAT_DAILY_MAX_REQUESTS` | The chat takes nothing from the checks |
| Reads of official tables | 30 a minute per server | fixed | These answers are not counted as a check |

- One atomic script checks the monthly ceiling and raises the counter, so simultaneous checks cannot pass it. A credit is
  taken before the search and never given back.
- One check has its own ceiling (`src/modules/verification/application/credit-ledger.ts`): 0 credits for the calculator or
  an official table, 1 for a normal check, 2 with a second search. `SECOND_SEARCH_ENABLED=false` switches the second one
  off. When a budget is used up, the check says "unavailable"; a wording rating never replaces it.
- A service that fails three times in a row is left alone for one minute
  (`src/modules/verification/application/circuit.ts`). A refusal caused by one request, such as `400` or `404`, does not
  count, so one visitor cannot switch a service off. When the browser cancels a request, the calls to the ML service, Tavily
  and Gemini are cancelled too.
- **Failure behaviour.** In production the protection fails closed. Without Redis, without a `RATE_LIMIT_HASH_SECRET` of at
  least 32 characters, or without an answer in time, routes return `503` and call no provider. Telegram then delivers the
  message again. Development uses the memory of one process, which is not suitable for several servers.

### What the limits do not prevent

- Two accounts, four to five people in the bot, or four addresses that use up their whole limit every day exhaust the month.
  One account alone uses about 95 % of the commands and 91 % of the traffic. There is no overall ceiling, because it would
  itself close the site to everybody else.
- Somebody behind a shared address can use up its day. Signed-in people continue, others wait until 05:00 in Tashkent.
  Support invoices wait for everybody behind that address; `/donate` in the bot still works.
- A person with a copied cookie can use up the owner's saves and plan checks until midnight UTC. The share of one sign-in
  does not prevent this, because each server counts it only in its own memory.
- Somebody can use up the day's reads of the holiday list. If an admin changes a holiday on such a day, no
  decoration is shown until the next day. After a long database failure a server may refuse, until midnight UTC, a person
  who retried many times.
- A refusal still is a function call at the host. Vercel's free plan includes
  [one million a month](https://vercel.com/docs/plans/hobby); after that, functions stop until 30 days have passed. Only a
  firewall rule stops requests earlier; it is described in [OPERATIONS.md](OPERATIONS.md#optional-firewall-rule). Limits per
  address do not stop a distributed attack. Vercel adds its own automatic DDoS protection.
- The limits are calculated for a site without plans. Review them before plans go on sale; see [PAYMENTS.md](PAYMENTS.md).

## Service token for the ML service

The Next.js server signs a new token for every request (`src/modules/verification/infrastructure/ml-service-auth.ts`), and
the ML service checks it before a model sees the text (`ml/src/rufact_ml/auth.py`). The framework reads and parses the body
before this check, but never more than 24,000 bytes. The token does not identify a user.

| Property | Value |
| --- | --- |
| Algorithm | HS256 with `ML_API_JWT_SECRET`, at least 32 bytes; the header must be exactly `{"alg":"HS256","typ":"JWT"}` |
| Issuer, audience, subject | `rufact-web`, `rufact-ml`, and `/predict` or `/uz-check`; a token for one path does not open the other |
| Lifetime | 30 seconds; the service accepts at most 60 seconds, with 5 seconds of clock difference |
| Request ID and body | A random UUID, equal to the `X-Request-ID` header, accepted once; the SHA-256 of the exact body |

- Comparisons take constant time, and every `401` has the same text. Without a secret the service answers `503`. Used
  request IDs are kept in the memory of one process. Several copies of the service would not share them.
- `RUFACT_ALLOWED_HOSTS` limits the accepted host names. The container runs in production mode, which switches the API pages
  off unless `RUFACT_API_DOCS_ENABLED=true`. `/health` and `/model-info` need no token. The container runs without root
  rights, development packages and a server header.
- A bounded number of predictions runs at once (4 by default, 2 in `render.yaml`). A request that waits longer than 500 ms
  gets `503`. Uvicorn limits connections to 16 and its waiting queue to 64.
- At start the service checks the SHA-256, size and version of the Russian and the English model file. The optional Uzbek
  draft (`RUFACT_UZ_MODEL_PATH`, not set by default) is loaded without a checksum. A `joblib` file can run code when it is
  loaded, so only files built by this project may be used; see [ml/README.md](../ml/README.md).

## Size and time limits

`src/platform/http/bounded-text.ts` counts bytes while it reads, so a missing or false `Content-Length` does not help.

| Input | Limit | Function limit |
| --- | --- | --- |
| `POST /api/analyze` | 24,000 bytes, text up to 5,000 characters | 30 s; the check ends itself after 27 s |
| `POST /api/chat` | 32,000 bytes; up to 7 messages of 2,000 characters, 10,000 together | 40 s |
| `POST /api/extract` | File up to 3 MB, 256 KB more for the form, 40 PDF pages, 10 s for a PDF, 16.8 million pixels for an image in it. DOCX: 10 s, 16 MB of unpacked XML, about 300,000 tags or 150,000 attributes, two at once on one server | 20 s |
| `POST /api/telegram/webhook` | 600,000 bytes, read only after the secret is checked; reason in [TELEGRAM.md](TELEGRAM.md) | 60 s |
| `POST /api/history`; `/api/auth/telegram`, `/api/admin/*` | 80,000 bytes; 4,000 bytes | |
| `POST /api/support/stars`; `/api/account`, `/api/agreement`, `/api/visit`, `/api/plan` | 1,024 bytes; 1,000 bytes. A request for an invoice must arrive within 3 s | 20 s for `/api/support/stars` |

The ML service accepts 24,000 bytes. Answers of other services are limited too: Tavily to 256,000 bytes, the Gemini judge
and `/predict` to 128,000, official tables to 64,000, the second look and the query writer to 32,000, Telegram payments to
16,384 and `/uz-check` to 4,000.

Uploaded files need a known extension (TXT, MD, CSV, JSON, PDF, DOCX), a matching or empty MIME type and, for PDF and DOCX,
the right first bytes. Only plain text without control characters is returned.

A DOCX is a ZIP archive of XML files, so a small file can hold a large amount of work. It is read in a thread of its own
(`src/modules/documents/server/docx-worker.ts`), which sees no settings of the server. The thread unpacks only the XML parts
and counts their real bytes, tags and attributes, because the sizes in an archive may be false and tags take the most
memory. Too many of them get `413`; a part with a document type (`<!DOCTYPE`) is refused. Mammoth then gets only the counted
parts. After 10 s the thread is ended and the answer is `422`. One server reads two DOCX files at once, and a third gets
`503`. Measure the memory again before you raise any of these limits.

## Untrusted content and prompt injection

Prompt injection is text that tries to give orders to the model. It can come from the visitor or from a web page. These
measures limit its effect; they do not prove that a model is never influenced.

- The visitor's text and the search results stand between `BEGIN UNTRUSTED` and `END UNTRUSTED` markers, and the
  instructions forbid following orders inside them. Exact copies of markers and source numbers are changed first, for the
  judge (`src/modules/verification/application/judge-prompt.ts`), the second look and the query writer alike.
- The model must answer in a strict JSON schema. Source addresses come only from the search result, the fixed official
  tables or reviewed records, and a quotation must exist in the text of its source. Code derives the final label. The
  browser checks the result again; see [VERIFICATION.md](VERIFICATION.md).
- A second model can only withdraw "false"; it can never add a verdict. The model that writes the second search query cannot
  add links, `site:` operators or changed numbers. The ML service's warning reaches the prompt only as fixed phrases.
- The chat has no web search and no tools. Questions about facts get a fixed text, page links come from a fixed list, and
  unknown addresses are removed from answers; see [AI_CHAT.md](AI_CHAT.md). User text is never rendered as HTML, and the bot
  escapes its replies.

## Outgoing requests and SSRF

- SSRF (server-side request forgery) makes a server open an address that an attacker chose. The server never opens an
  address from a visitor, a search result or a model. Search results already contain the text. Source links are only shown,
  and only as `https` without a user name or password (`safeSourceHref`).
- Requests go to fixed hosts: `api.tavily.com`, `generativelanguage.googleapis.com`, `api.telegram.org`, `cbu.uz`,
  `api.stat.uz`, and the configured ML service and Redis. Table addresses are built from a known currency code and a date.
  Requests to Tavily, Gemini, Telegram, the ML service and the official tables refuse redirects, so a key, a token or a
  text never follows one to another address (`tests/unit/platform/outgoing-requests.test.mjs`).
- `SUPPORT_CONTACT_URL` must be `https` without credentials, port, IP address or internal host name. In production
  `ML_API_URL` must be `https`; only this computer itself (`localhost`, `127.0.0.1`, `[::1]`) may be `http`. With another
  address the site works as if there were no ML service (`src/modules/verification/domain/ml-service-url.ts`).

## Web protection

`next.config.ts` sends the security headers with every answer:

- The Content Security Policy allows only the site's own origin: no frames, plugins, media, external scripts or connections.
- `Strict-Transport-Security` lasts two years, with subdomains and preload. `X-Content-Type-Options` is `nosniff` and
  `X-Frame-Options` is `DENY`. The opener and resource policies are `same-origin`. Camera, microphone, location, payment and
  USB are switched off. `X-Powered-By` is removed.

Personal answers carry `Cache-Control: private, no-store`. Requests from other sites (CSRF) are refused with `403`. All
routes use one check (`src/platform/http/strict-origin.ts`): the host in `Origin` must be the one under which the visitor
opened the site (`X-Forwarded-Host`, otherwise `Host`), and an `http` page never matches a site that was asked over `https`.

| Routes | Rule |
| --- | --- |
| `/api/analyze`, `/api/extract`, `/api/chat` | `Sec-Fetch-Site`, if present, must be `same-origin` or `same-site`; `Origin`, if present, must match. A script without both headers is accepted |
| Every route that changes something with a cookie, and `/api/support/stars` | `Origin` is required and must match; `Sec-Fetch-Site`, if present, must be `same-origin` |
| `GET /api/plan`, `/api/history`, `/api/account` | Not opened by another site. Safari before 16.4 does not report this; there an address opened as a page is refused |

Checks, chat and uploads run the guards in this order: origin, agreement (`428`), limits (`429`, `503`), content type
(`415`), size (`413`), fields (`400`). Invoice routes check the fields first, so a wrong request uses up nothing.

## Telegram webhook

- `TELEGRAM_WEBHOOK_SECRET` has 32 to 256 characters and is compared in constant time before the body is read. A wrong
  secret gets `401`, a missing configuration `503`.
- Only private chats are processed, and the sender must be a person and the owner of the chat. Payments are handled first
  and pass no AI or message limit.
- **Repeated deliveries.** Each update has a lock of 90 seconds and a "done" mark of 48 hours. A stored reply (up to 24
  hours) avoids a second provider call when sending failed. A crash between sending and marking can still send the reply
  twice.
- A forwarded `/agree` or `/forget` does not count, because the person did not write it. Setup and commands are in
  [TELEGRAM.md](TELEGRAM.md).

## Payment boundary

Payments use Telegram Stars. Support and plans are off by default. Prices, refunds and activation are in
[PAYMENTS.md](PAYMENTS.md). The security rules are:

- The browser sends only an amount (1 to 10,000 Stars) or a plan name, and a language. It cannot state the price of a plan,
  a payer or a payment status. The answer is only a `https://t.me/$…` link, which is no proof of payment.
- The server stores a random 192-bit reference before it contacts Telegram. Atomic scripts bind one invoice to one payer,
  one query, the expected amount, the currency `XTR` and a unique charge ID. A repeated event creates no second receipt.
- A receipt that cannot be verified gives `503`, so Telegram repeats it. It never becomes a false success.
- Payment keys depend on the bot's ID, not on its token, so a new token does not hide earlier receipts. Never clear Redis or
  change the namespace to "repair" pending payments.
- The support page, the plans and the bot each have 100 invoices a day (`SUPPORT_DAILY_LIMIT`). For plans and for the bot
  one Telegram account gets a tenth, which is 10. A refused request takes nothing from the shared budget. No public route
  lists receipts or starts a refund.
- Remaining risk: five addresses can use up the support page's day, and ten Telegram accounts the day of the plans or of the
  bot. Five requests from one address also block plan purchases from it for up to 10 minutes.

## Admin panel

Only the people named in `ADMIN_TELEGRAM_IDS` can open `/admin` and `/api/admin/*`. See [ADMIN.md](ADMIN.md).

| Risk | Protection |
| --- | --- |
| A stranger opens the panel or its API | The numeric ID is checked on every request; everybody else gets `404` for every method |
| A user name passes to another person; a mistake in the setting | User names are not used; one malformed entry or more than 10 entries let nobody in |
| A stolen or forgotten ordinary sign-in | A second cookie for 12 hours, signed with a separate key |
| A copied admin cookie, or signed Telegram data in a log | One session per admin; a new confirmation or a sign-out ends all copies; each Telegram signature is accepted once |
| Another site acts for an admin | SameSite=Strict, exact `Origin`, JSON only, no frames |
| Markup in a holiday name | Control characters are removed, at most 60 characters, shown as text; decorations come from a fixed list |
| Looking at people without a reason | Opening a person's page is logged before it is shown, once a day for each person |
| A silent database | The panel is closed to everybody |

Remaining risks:

- Opening the list of accounts, with last address and device, is not logged; `/privacy` says so. `404` hides the data, not
  the existence of the panel, because the names of its script files are visible.
- Whoever controls an admin's Telegram account can open the panel. Two-step verification in Telegram is necessary.
  Old deployments keep their old admin list and use the same database. Vercel's Deployment Protection must stay on.
- If the database is silent during sign-out, the server session lives until its 12 hours end. A script injected into the
  site would act as an admin. Decorations are therefore code, not uploaded files.

## Agreement, records and retention

Nobody can check, ask, upload, save or buy a plan before agreeing to the privacy policy. Its version is `NOTICE_VERSION` in
`src/modules/activity/domain/activity.ts`, currently 2. A higher version asks everybody again.

- The routes answer `428` before any limit or database question. The bot asks before it looks at a text. An outdated page
  gets `409 notice`, and a page that shows another account than the one signed in gets `409 account`.
- The cookie opens nothing and names nobody. The server stores the agreement of an account in the database. Sign-in creates
  it only if the box was ticked at that sign-in, at most 10 minutes earlier. Sign-out, deletion and withdrawal clear it.
- Withdrawal needs no confirmation by Telegram, because it must be as easy as agreeing. The price: a person with a stolen
  cookie can erase saved texts. Without a sign-in the agreement belongs to the browser. The site cannot notice that another
  person now uses it.

Visits and actions are recorded only for people who agreed while signed in, or in the bot (there only the actions), and only
while `PRIVACY_OPERATOR`, `PRIVACY_CONTACT` and `PRIVACY_DATABASE_COUNTRY` are valid. Saved texts also need
`HISTORY_ENABLED=true`.

| Data | Bound | Kept for |
| --- | --- | --- |
| Account: Telegram ID, name, user name, time of agreement | 500 accounts, deleted ones included | 365 days after the last use |
| Visits (time, IP address, country, city, device, language, page); actions | 100 visits, one in 30 minutes; 200 actions | 30 days |
| Browsers | 20 per account | 365 days after the last visit |
| Checked texts; chats | 20 of 5,000 characters; 5 of 20,000; 200 people | 30 days |
| Deleted account: identity, visits, actions | texts are erased at once | 30 days, cannot be extended |
| Ended sign-ins, only as hashes | | 400 days |
| Profile picture: a random pattern under a hash of the account | 4,096 patterns | as long as the account |
| Bot: last 3 exchanges; reply not sent yet; language; agreement; chat mode | | 30 minutes; 24 hours; 30 days; 365 days; until it is switched off |
| History in the browser, off by default, never sent to the server | 20 texts without their sources | 30 days |
| Plan receipts; support receipts; unpaid invoices | | 400 days; 90 days; 24 hours |
| Admin log; list of opened accounts | 1,000 entries; 5,000 entries | 365 days |
| Daily counters; performance counters without people or texts | | 2 days; 35 days |

- Without a sign-in the website stores no checked text, chat or file on the server.
- **Encryption.** Account data and texts are sealed with AES-256-GCM. The key comes from `SESSION_SECRET` through
  HKDF-SHA256, separately for each purpose. Each value opens only for its own account and field.
- Keys of these records contain only HMACs. Payment records, plan counters and the panel's session, counter and log contain
  the Telegram ID itself.
- Accounts, visits and actions are written together with their end, or not at all. A saved text gets its own end in the same
  script. If the database refuses that, the server log says so, and the whole history ends 30 days after the last save.
- The agreement check and the write are one script, so nothing is added after an account is deleted. Of a chat only the
  newest question and answer are taken, so what a tab still holds from somebody else never gets into an account. Country and
  city are believed only on Vercel.
- **Visits, addresses, devices and actions are shown only in the panel** (decided on 27 December 2026). The person they
  belong to learns from the site only that they are recorded, who sees them, where to ask, and after a deletion the day when
  the rest is erased. `GET` and `POST /api/account` do not even read them for an answer, so a stolen cookie shows nobody
  where its owner was. The price: a person can no longer see a stranger's browser in a list. What helps in case of doubt is
  "Sign out everywhere else".
- **The site owner can read saved texts and chats** of signed-in people (decided on 24 December 2026). The policy and the
  text at the box say so. Texts saved before the person agreed to version 2 are only counted. `/forget` in the bot does not
  delete payment records or texts saved on the website.
- Texts go to Tavily and to Google Gemini on its free plan; `/privacy` says so. By their terms, read on 13 December 2026,
  Tavily may use them to improve its service and to train models, and Google may use them to improve its products and
  people may read them. RuFact cannot delete what these services received.
- The same Gemini terms name two conditions that the site neither checks nor mentions: users must be at least 18, and an
  application for users in the European Economic Area, Switzerland or the United Kingdom needs the paid plan. Read the
  present terms and decide what follows from them; this is an open point for the owner.

Remaining risks:

- Whoever has both the database and `SESSION_SECRET` can read the records. How long the database provider keeps backups was
  not found in its documentation.
- The list of browsers in the panel is not complete, and a copied cookie looks like the same browser. The withdrawal button on `/privacy`
  acts on the account that is signed in at that moment. If a withdrawal elsewhere and a new tick happen within the same
  three seconds, the tick wins.
- A lawyer has not assessed whether storing personal data outside Uzbekistan meets the law of Uzbekistan (ZRU-547, article
  27¹), or whether the bot meets Telegram's terms for bots on privacy, deletion, encryption and consent.

## Logging

The application logs only fixed sentences about its own failures, for example "A visit could not be stored." It never logs
texts, IP addresses, Telegram IDs, cookies, tokens, keys, charge IDs or answers of providers. The host keeps its own request
log. The data that Telegram signs for a sign-in is part of a page address for a moment, so it can appear there. It is
useless after 10 minutes.

## API v2

`/api/v2/check` answers `404` unless `VERIFY_V5_ENABLED=true`, and never works in production. It uses the engine and the
limits of the website. A repeated request with the same ID and text starts no new search. A result needs a token signed by
the server, is kept for one hour (at most one day) and can be deleted; a cancelled check leaves none. **The route does not
check the agreement; add this check before enabling it.** See [API.md](API.md).

## Known risks and dependency findings

- The Content Security Policy allows `'unsafe-inline'` scripts and styles, because Next.js needs them at present. A policy
  with nonces (one-time values for each script) is not implemented.
- Limits and the origin check trust the headers of the host. On a host other than Vercel, the proxy must overwrite
  `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto`. A rollback to a release from before the list of ended
  sign-ins makes them valid again. Prefer a new release.

| Audit | Result | Installed now |
| --- | --- | --- |
| 13 October 2026, all packages | Eight entries from two causes, both denial of service without a fixed release on that date: `braces` ([GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)) below ESLint and `sprintf-js` ([GHSA-hp3w-g68c-fv3c](https://github.com/advisories/GHSA-hp3w-g68c-fv3c)) below Mammoth. Production only: three moderate entries | `braces` 3.0.3 (development only), `sprintf-js` 1.0.3 |
| 22 December 2026, production packages | `next` 16.3.8 (two critical advisories, assessed as not reachable), `undici` and `zod` (high), `semver` (moderate) | `next` 16.5.3, `undici` 7.30.5, `zod` 4.6.7, `semver` 7.8.6 |

No audit after these upgrades is recorded, so run it again before relying on this table. `sprintf-js` belongs to Mammoth's
command-line tool; RuFact calls only the library function `extractRawText`, and the checked path did not load the package.
This is an assessment, not a proof. `npm audit fix --force` proposed major downgrades and is not used.

## Deliberately not implemented

- Password sign-in; roles other than the admin; a CAPTCHA; hidden device recognition by fonts, screen or canvas.
- End-to-end encryption of saved texts, and central security monitoring (SIEM).
- A firewall rule from code. It needs observed production traffic and the owner's approval first.
- A guarantee of truth. A result depends on the search and the sources, so the sources are shown.

## Release audit

- Run `npm run check`, `npm run test:e2e` and `npm audit --omit=dev` before every production release. CI runs the first two,
  but no dependency audit.
- `npm run check` begins with a search for values that look like Google keys or Telegram bot tokens. It does not know other
  kinds of secrets, and it skips local `.env` files.
- [OPERATIONS.md](OPERATIONS.md) describes the remaining steps: `pip-audit` for the Python packages, the container smoke
  test, and the diagnostic commands that try the database scripts with invented data.

## Incident response

1. **Quota use grows.** Set `INTERNET_MONTHLY_MAX_CREDITS=0` to stop every search, or `GEMINI_REVIEW_ENABLED=false` to stop
   Gemini, and redeploy.
2. **A flood of requests.** Move a prepared firewall rule from logging to limiting after its scope is checked.
3. **A leaked secret.** Revoke or replace it at once and redeploy. `ML_API_JWT_SECRET` must change on both services
   together. [OPERATIONS.md](OPERATIONS.md) lists what each new secret breaks.
4. **A stolen account.** The owner signs in again and uses "Sign out everywhere else". An admin can also do this.
5. **Investigation.** Search the host's request log by request ID and time. Never copy texts, tokens or keys into notes.
6. **A faulty release.** Return the Vercel deployment and the ML image to the last verified release. Read first what
   [a rollback](OPERATIONS.md#rollback-and-switches) changes.
