# HTTP API

This document describes every HTTP route of the RuFact website: who may call it, what it accepts and what it answers.
How a check reaches its result is in [VERIFICATION.md](VERIFICATION.md).

The page `/api-docs` and the file `/openapi.json` describe three routes for outside developers: analyze, chat and
extract. All other routes serve the website, the admin panel or Telegram. The format can change without notice.

Each route is a `route.ts` under `src/app`. A change of the analyze answer needs the types (`analysis.ts` and
`source-review.ts` in `src/modules/verification/domain`), the reader of the website
(`src/modules/verification/client/read-analysis.ts`), `src/modules/api-docs/domain/api-docs.ts` and this document. Tests:
`npm run test:unit -- verification`.

## Common rules

- The public address is `https://rufact.vercel.app`. There is no API key.
- CORS is not enabled: a page of another site cannot read an answer. Call the API from a server or a script.
- Bodies and answers are JSON in UTF-8 unless this document says otherwise.
- Answers of the `/api` routes have `Cache-Control: private, no-store`, because they can contain a visitor's text.
- `200` means that the request was handled, also when a check has no result. The other codes mean the same in all
  routes: `400`, `413` and `415` a body that is wrong, too large or not of the expected type; `401` nobody is signed in;
  `403` a request from another site; `405` a method that the route does not have; `428` no agreement; `429` a limit is
  reached; `503` the database, the limit store or a needed setting is missing or does not answer.
- `error` is a sentence for people in the answers of analyze, chat, extract, history, plan and sign-in, often in
  Russian. Decide by the status code and do not parse the sentence. Other routes use short codes such as `out`.

### Where a request may come from

- **analyze, chat, extract:** `Origin` and `Sec-Fetch-Site` are optional, so a script can call them. If a browser sends
  them, they must name the same site. The host in `Origin` is compared with the host that was asked.
- **Every other `POST` of the website and the admin panel:** `Origin` is required and must match the host.
  `Sec-Fetch-Site`, if present, must be `same-origin`.
- **`GET` of account, history and plan:** refused when `Sec-Fetch-Site` names another site, or when that header is
  missing and the request asks for an HTML page. Another site could otherwise use up the visitor's daily limit.

### Agreement and sign-in

A visitor must agree to the privacy policy before RuFact accepts a text. The agreement is the cookie `rufact_agreed`
with the number of the current policy version, now `2`. `POST /api/agreement` sets it. A script sends the cookie itself
after its operator has read the policy. Without it, analyze, chat, extract, `POST /api/plan` and the history actions
`save` and `enable` answer `428` with `{"error":"agree"}`, and the text is neither processed nor stored. Sign-in goes
through Telegram and sets the signed cookie `rufact_session`.

### Rate limits

The numbers and their reasons are in [SECURITY.md](SECURITY.md). The route table names these classes: **Request**
(analyses and chat questions together, per minute for an address and per day for an account or an address), **Source
check** (checks that search the internet: per client, per day for the whole site, and the monthly search credits),
**Chat AI** (chat questions that an AI model answers: per client and per day for the whole site), **File** (uploads),
**Invoice** (new Telegram invoices), **Account** (each kind of account request has its own daily number) and **Admin**
(the admin panel).

`429` from analyze, chat, extract and `/api/support/stars` carries `Retry-After` in seconds and usually `RateLimit-*`
headers. When a day is used up, the wait ends at midnight UTC. The other routes send no such header. In production a
limit store that does not work means `503`, never an unlimited route.

Analyze, chat and extract check the origin, the agreement and the first limit before they read the body, so a wrong body
also counts. The two invoice routes check the fields first, so a wrong body does not use up invoices.

## Routes at a glance

| Route | Purpose | Caller | Body limit | Limit class |
| --- | --- | --- | --- | --- |
| `POST /api/analyze` | Check a text | Anyone who agreed | 24,000 bytes | Request, Source check |
| `POST /api/chat` | Ask the site helper | Anyone who agreed | 32,000 bytes | Request, Chat AI |
| `POST /api/extract` | Read the text of a file | Anyone who agreed | 3 MiB per file | File |
| `GET, POST /api/history` | Saved checks and chats | Signed in | 80,000 bytes | Account |
| `GET /api/plan` | Plans and current limits | Anyone on the site | none | Account, if signed in |
| `POST /api/plan` | Invoice for a plan | Signed in and agreed | 1,000 bytes | Account, Invoice |
| `POST /api/support/stars` | Invoice for voluntary support | Anyone on the site | 1,024 bytes | Invoice |
| `GET, POST /api/account` | Account records and deletion | Signed in | 1,000 bytes | Account |
| `POST /api/agreement` | Give or withdraw the agreement | Anyone on the site | 1,000 bytes | Account, if signed in |
| `POST /api/visit` | Record a page view | Signed in and agreed | 1,000 bytes | Account |
| `POST /api/auth/telegram` | Sign in | Telegram login data | 4,000 bytes | Account |
| `POST /api/auth/logout` | Sign out | Anyone on the site | not read | none |
| `POST /api/admin/holidays` | Change holidays | Admin | 4,000 bytes | Admin |
| `POST /api/admin/accounts` | End sign-ins, erase accounts | Admin | 4,000 bytes | Admin |
| `POST /api/telegram/webhook` | Bot messages and payments | Telegram only | 600,000 bytes | Own limits of the bot |
| `GET /holidays.json` | Holidays for the decoration | Everybody | none | none |
| `GET /openapi.json` | OpenAPI description | Everybody | none | none |
| `/api/v2/check` | Switched off | Nobody in production | 24,000 bytes | Request, Source check |

## `POST /api/analyze`

The route checks one text. A check can take about 25 seconds. The server stops after 30 seconds, and the hosting
platform can then answer with its own `504`, so a client should wait a little longer. The website waits 32 seconds.

### Request

`Content-Type` must be `application/json`. Unknown fields are ignored.

| Field | Type | Meaning |
| --- | --- | --- |
| `text` | string, required | 1–5,000 characters after spaces at both ends are removed |
| `locale` | `uz`, `ru`, `en` | Language of the explanations. Any other value or no value means `uz`. |
| `topic` | `general`, `news`, `sport`, `health`, `science`, `politics` | Hint for the search, not a filter. Default `general`. An unknown value gets `400`. |
| `useGemini` | boolean | `true` asks for a source check. Any other type gets `400`. |

The text decides which way is used. The first rule that fits wins:

1. The whole text is a supported equation, such as `2+2=5`: it is calculated. No outside service is asked.
2. The text is Uzbek: it always gets a source check, also with `useGemini: false`, because no wording model rates Uzbek
   texts.
3. `useGemini` is `true`: the text gets a source check.
4. The text is Russian or English and the wording model is configured: its wording is rated.
5. Otherwise the answer is `UNSURE` with `meta.engine` `unavailable`.

In a source check, a text that states only an official exchange rate of the Central Bank of Uzbekistan (USD, EUR or RUB)
is first compared with the bank's own table. If the table decides, nothing is searched and no source check is counted.

### Answer

| Field | Always sent | Meaning |
| --- | --- | --- |
| `label` | yes | `REAL`, `FAKE` or `UNSURE`. What it is about depends on `meta.engine` and `geminiReview`, see below. |
| `confidence` | yes | 0–1. Only a wording rating uses it. It is 0 in every other answer. |
| `meta.engine` | yes | `external-model` (wording rating), `calculation`, or `unavailable` (neither of the two, so in every source check) |
| `meta.engineVersion` | yes | `arithmetic-v1`, `uzbek-source-only-v1`, `no-statistical-model`, or the version of the wording model |
| `meta.externalSourcesChecked` | yes | `true` only when the source check is complete |
| `meta.inputLanguage` | yes | Detected language: `uz`, `ru`, `en` or `unknown`. A calculation always has `unknown`. |
| `meta.language` | no | `ru` or `en`, only in a wording rating |
| `explanation` | no | Reason for a calculation or a wording rating |
| `signals`, `evidence` | no | Features of the wording. Empty lists in a source check. |
| `geminiReview` | no | The source check. Present when one was requested or required, but never in a calculation. |
| `calculation` | no | The arithmetic review |

### How to read an answer

1. `meta.engine` is `calculation`: the result is about the equation.
2. `geminiReview.status` is `complete`: the verdict is `geminiReview.label`. **The outer `label` is `UNSURE` and
   `confidence` is 0 in every source check.** A client that reads only the outer label sees no verdict.
3. `geminiReview.status` or `meta.engine` is `unavailable`, or the outer `label` is `UNSURE`: there is no verdict.
4. Otherwise the outer `label` is a wording rating. It is not a verdict about facts.

A client that meets something it does not know follows these rules:

- Treat an unknown label, status, assessment or reason, or a missing field, as "not checked". Never as `REAL` or `FAKE`.
- `UNSURE`, `UNVERIFIED` and `unavailable` do not mean that a text is false.
- Do not show `confidence` as a probability of truth, and do not turn `certainty` into a percentage. Show the sources
  with the verdict, so that a reader can open them.
- Refuse an answer that breaks the format, and do not repair it. The website shows such a source check as unavailable
  (`invalid-response`).

### Source check: `geminiReview`

`provider` is always `gemini`. When the check did not finish, `status` is `unavailable`, and the only other field is
`reason`. When it finished, `status` is `complete`, and the object has all of these fields:

| Field | Meaning |
| --- | --- |
| `model` | Gemini model that judged the text, or `cbu-rate-table` for an exchange rate |
| `promptVersion` | Version of the format, now `misinfo-tavily-v4` |
| `label` | `REAL`, `FAKE` or `UNSURE` for the whole text |
| `certainty` | `low`, `medium` or `high`. A quality mark for the evidence, not a measured probability. |
| `explanation` | Summary, 10–1,200 characters |
| `warningSigns` | 0–5 notes of the model about the text, up to 220 characters each. They do not change the label. With `REAL` they are often empty remarks, so the website does not show them there. |
| `claims` | 1–6 claims taken from the text |
| `coverage` | `complete`, or `partial` when a part of the text was not checked |
| `searchQueries` | One or two queries that were sent to the search. For an exchange rate, the table entry that was read, such as `cbu.uz USD 2026-12-24`. |
| `sources` | 1–8 pages: `id` (`source-1`, …), `title`, and `url` (HTTPS). They come from the search or a direct read, never from the AI model. |
| `externalSourcesChecked`, `agreesWithPrimary` | Always `true` and always `null`. The second one is kept from an earlier format. |

Each claim has these fields:

| Field | Meaning |
| --- | --- |
| `id` | `claim-1`, `claim-2`, … |
| `quote` | Exact passage of the submitted text, 4–320 characters |
| `kind` | `FACTUAL` or `OPINION`. A forecast is an opinion. |
| `assessment` | Result for this claim, see the next table |
| `explanation` | Reason, 10–500 characters |
| `evidence` | 0–2 items with `sourceId` and `quote`, an exact passage of that source (10–360 characters) |
| `correction` | `null`, or `text` (4–320 characters) with its own `evidence`. Only for a `CONTRADICTED` claim, and `null` when the sources refute it without naming the right fact. |
| `needsExternalVerification` | `true` exactly for a factual claim that is `MIXED` or `UNVERIFIED` |

| `assessment` | Meaning | `evidence` |
| --- | --- | --- |
| `SUPPORTED` | The quoted sources confirm the claim | at least one |
| `CONTRADICTED` | The quoted sources state something that excludes the claim | at least one |
| `MIXED` | The sources disagree, or a person did say it but its content is contradicted | possible |
| `UNVERIFIED` | The evidence does not settle the claim. This is not a sign that it is false. | possible |
| `NOT_APPLICABLE` | The claim is an opinion | always empty |

The label follows from the claims. One `CONTRADICTED` claim makes the text `FAKE`. `REAL` needs `coverage: "complete"`,
at least one factual claim, and `SUPPORTED` for every factual claim. Everything else is `UNSURE`, for example a text
with opinions only.

**Statements and quotations.** For "person X said Y" the check asks two questions: was it said, and is Y true. The
answer has no separate field for them. A true report of a false statement is `MIXED`. A statement that was made but is
not confirmed is `UNVERIFIED`. A statement that was not made is `CONTRADICTED`. The first sentence of `explanation`
names the case. All combinations are in [VERIFICATION.md](VERIFICATION.md). Outdated and misleading claims have no field
either: the comparison of events that would find them is built, but stays off until it is measured.

An unavailable check has one of these reasons. None of them says anything about the text. The type also contains
`primary-unavailable`, which the server does not send.

| `reason` | Why there is no result |
| --- | --- |
| `not-configured`, `search-not-configured` | The source check is switched off, or a key is missing |
| `search-rate-limited` | A source check limit, the monthly credits or the search service's own limit is used up |
| `search-error` | The search or the limit store failed, or the search is paused after repeated failures |
| `no-search-results` | The search found nothing usable |
| `timeout` | The time for the check ran out |
| `rate-limited` | Gemini refused because of its own limit, and the backup model gave no result |
| `blocked` | Gemini's safety filter stopped the answer |
| `invalid-response` | The answer of the AI model did not pass validation |
| `upstream-error` | Gemini failed in another way |

### Arithmetic review: `calculation`

The outer `label` is `REAL` for a correct equation and `FAKE` for a wrong one. `calculation` contains `expression`,
`left`, `right`, `leftValue`, `rightValue`, `correct` and `correction` (`null` or a text such as `2+2 = 4`). The code
counts with exact fractions and never runs the text as code. It supports `+ - * /` (also `×`, `÷`, `−` and full-width
characters), signs, brackets and decimals, up to 200 characters, 12 digits per number, 32 operations, 16 nested brackets
and 256 digits for a value in between. Division by zero, another notation or an equation inside a sentence is handled
like any other text.

### Clients that ask without a source check

A Russian or English text with `useGemini: false` or without the field gets a wording rating. `label` then says which
class of training texts the wording resembles, and `confidence` is the calibrated score of the model for that class. The
model looks nothing up: a false sentence in a neutral style can be `REAL`, and a true one in a loud style can be `FAKE`.
Do not present this rating as a fact check. See [ml/MODEL_CARD.md](../ml/MODEL_CARD.md) for the model and its limits.

`explanation` is in the language of the text, not in `locale`. Up to four `signals` (`id`, `title`, `description`,
`tone`, `severity`, `evidenceIds`) point to passages in `evidence` (`id`, `start`, `end`, `quote`, `signalId`, `tone`).
If the model does not answer, the answer is `UNSURE` with engine `unavailable`.

### Example

The example shows the form of an answer. The source address is invented.

```bash
curl https://rufact.vercel.app/api/analyze \
  -H "Content-Type: application/json" -b "rufact_agreed=2" \
  -d '{"text":"Samarkand is the capital of Uzbekistan.","locale":"en","useGemini":true}'
```

```json
{
  "label": "UNSURE", "confidence": 0, "signals": [], "evidence": [],
  "meta": { "engine": "unavailable", "engineVersion": "no-statistical-model", "inputLanguage": "en", "externalSourcesChecked": true },
  "geminiReview": {
    "status": "complete", "provider": "gemini", "model": "gemini-3.5-flash-lite", "promptVersion": "misinfo-tavily-v4",
    "label": "FAKE", "certainty": "high", "explanation": "The constitution names Tashkent as the capital, not Samarkand.",
    "warningSigns": [], "coverage": "complete", "externalSourcesChecked": true, "agreesWithPrimary": null,
    "claims": [{
      "id": "claim-1", "quote": "Samarkand is the capital of Uzbekistan.", "kind": "FACTUAL", "assessment": "CONTRADICTED",
      "explanation": "The quoted article names Tashkent as the capital, not Samarkand.", "needsExternalVerification": false,
      "evidence": [{ "sourceId": "source-1", "quote": "The capital of the Republic of Uzbekistan shall be the city of Tashkent." }],
      "correction": {
        "text": "Tashkent is the capital of Uzbekistan.",
        "evidence": [{ "sourceId": "source-1", "quote": "The capital of the Republic of Uzbekistan shall be the city of Tashkent." }]
      }
    }],
    "searchQueries": ["Samarkand is the capital of Uzbekistan."],
    "sources": [{ "id": "source-1", "title": "Constitution of the Republic of Uzbekistan", "url": "https://example.org/constitution" }]
  }
}
```

## `POST /api/chat`

The helper explains the site. It never judges facts, see [AI_CHAT.md](AI_CHAT.md).

- **Body:** `locale` (`uz`, `ru` or `en`, required) and `messages`, a list of 1, 3, 5 or 7 items with `role` and
  `content`. Roles alternate, `user` first and last. A message has up to 2,000 characters, all together up to 10,000.
- **Answer:** `status: "complete"`, `text` (up to 2,000 characters), `sources` (always empty), and optionally `pages`
  (up to three pages of the site to open) and `toCheck: true` (the question belongs on the check page).
- **No answer:** `429` or `503` with `status: "unavailable"` and `reason`: `limited`, `not-configured` or
  `provider-unavailable`. If the limit store does not work, the `503` has `error` instead.
- Greetings, known questions of the guide and equations need no AI model and count only as a request.

## `POST /api/extract`

The route reads the text of a file and stores nothing. The body is `multipart/form-data` with the field `file`.

- **Files:** TXT, MD, CSV, JSON, PDF and DOCX, up to 3 MiB (the whole body may have 256 KiB more). The name, the type
  and, for PDF and DOCX, the first bytes must match. A PDF has up to 40 pages, a DOCX up to 16 MiB of unpacked XML and
  about 300,000 tags or 150,000 attributes; more get `413`. A file that cannot be read, such as a scanned PDF, or a DOCX
  that takes longer than 10 seconds gets `422`. While the server reads two other DOCX files, a third gets `503`.
- **Answer:** `text` (up to 5,000 characters, cut at the end of a sentence or word), `truncated`, `fileName`, `format`
  (`text`, `pdf` or `docx`), `originalCharacters` and, for a PDF, `pages`.

## Account routes

The website uses these routes with its cookies. They are not meant for scripts.

### `/api/history`

- **`GET`** answers `available`, `signedIn`, `saving` (`on`, `off`, `full` or `agree`), `checks` (`id`, `at`, `text`)
  and `chats` (`id`, `at`, `turns`), and for a signed-in visitor `id` and optionally `admin` and `avatar`. Without
  sign-in the status is also `200`, with empty lists. A `429` still holds the account's `id`, so that the page can offer
  to switch saving off, which has a limit of its own.
- **`POST`** takes `action` (`enable`, `disable`, `save` or `remove`), for the last two `kind` (`check` or `chat`) and
  `id`, and for `save` also `data`: a text of up to 5,000 characters, or the turns of a chat.
- The optional field `account` names the account that the page shows. `409` means that another one is signed in or that
  saving is off, `412` that the data changed in the meantime, and `507` that there is no room for another account.
- The server keeps the newest 20 checks and 5 chats for 30 days, for up to 200 accounts. Deleting needs no agreement.

### `/api/plan` and `/api/support/stars`

Both `POST` routes create a Telegram invoice and answer its address in `url`. See [PAYMENTS.md](PAYMENTS.md).

- **`GET /api/plan`** answers `enabled`, `durationDays`, `free`, `plans` (`id`, `stars`, `dailyChecks`, `windowChecks`,
  `rank`), `signedIn`, `current`, `currentKnown` and `limits`. `currentKnown: false` means that the plan could not be
  read, not that there is none.
- **`POST /api/plan`** takes `plan` (`plus`, `pro` or `ultra`) and optionally `locale`. The server sets the price. `409`
  means that a higher plan is active, and `503` also that plans are not on sale.
- **`POST /api/support/stars`** takes exactly `amount` (whole number, 1–10,000 Telegram Stars) and `locale`. It needs
  neither sign-in nor agreement. It answers `503` `disabled` unless `SUPPORT_STARS_ENABLED=true` and the bot, Redis, the
  secrets and the contact address are configured.

### Account, agreement, visits and sign-in

- **`GET /api/account`** answers `signedIn: false`, or `id`, `offered`, `confirmed`, `account`, `full`, `erased`,
  `visits`, `actions` and `signIns`. IP addresses are shortened unless the visitor signed in during the last 10 minutes.
- **`POST /api/account`** takes `id` and `action`: `end-session` (with `session`), `end-others`, `delete` or `withdraw`.
  All but `withdraw` need a sign-in from the last 10 minutes. `withdraw` is only for an account that agreed to an
  earlier policy version. The answer is the new view, or `signedIn: false` after a deletion.
- **`POST /api/agreement`** takes `agree` (boolean), `version` (required to agree), `page`, `locale`, and optionally
  `id` and `model` (the device). It answers `ok` and `saving`, and sets or removes the cookie. It works without sign-in.
  For a signed-in visitor `agree: false` also ends the account records and deletes the saved texts.
- **`POST /api/visit`** takes `page`, `locale` and optionally `model`. An unknown page is stored as `other`.
- **Error codes** of these three routes: `invalid` 400, `out` and `confirm` (sign in again) 401, `rejected` 403,
  `account` (another one is signed in), `notice` (old policy version) and `off` (nothing is recorded) 409, `missing`
  410, `large` 413, `json` 415, `busy` 429, `silent` and `unavailable` 503.
- **`POST /api/auth/telegram`** takes the fields of the Telegram Login Widget and optionally `ticked`. The server checks
  Telegram's signature and refuses data older than 10 minutes with `401`. The answer sets the session cookie.
- **`POST /api/auth/logout`** answers `ok` and `ended` and removes the cookies. `ended: false` means that the database
  could not record the end, so a copy of the cookie would still work.

## Admin, Telegram and static routes

- **Both admin routes** answer an empty `404` for every method to everybody except an admin, so they do not
  show that they exist. For an admin, `401` `confirm` means "sign in again", and `410` `missing` that the entry
  is gone. The panel is described in [ADMIN.md](ADMIN.md).
- **`POST /api/admin/holidays`** takes `action`: `save` (with `holiday`, and `id` for an existing one), `dates` (`id`,
  `dates` or `null`), `switch` (`id`, `on`) or `remove` (`id`). It answers `holidays` and optionally `log`. `400` can name
  the wrong fields in `problems`, and `409` `full` means that no more holidays fit.
- **`POST /api/admin/accounts`** takes `account` and `action`: `end-session` (with `session`), `end-all` or `erase`. It
  answers `signIns` or `erased: true`. `409` `own` means that the admin's own account cannot be changed here.
- **`POST /api/telegram/webhook`** is only for Telegram. The header `X-Telegram-Bot-Api-Secret-Token` is checked before
  the body is read: a wrong secret gets `401`, a missing configuration `503`. The answer is `{"ok":true}`, or `503` when
  Telegram must deliver the update again. An update that is too large is skipped with `200`, because otherwise Telegram
  repeats it. See [TELEGRAM.md](TELEGRAM.md).
- **`GET /holidays.json`** answers `holidays`, a list of `names` (`uz`, `ru`, `en`), `decoration`, `from` and `to`:
  whole days in Tashkent, both ends included. It holds holidays that run now or start within 14 days. The file is kept
  for 300 seconds and is built again right after a change in the panel. It is the same for every visitor.
- **`GET /openapi.json`** is a static OpenAPI 3.1.0 description of analyze, chat and extract. It is made from
  the same data as the page `/api-docs`.

## `/api/v2/check` is switched off

This route delivers the same check as a stream, so that a client can reconnect and cancel. It is not another kind of
check. It answers an empty `404` with `no-store` unless `VERIFY_V5_ENABLED=true` and Redis are configured, and **always
in production**, whatever the setting says. The reason: it does not ask for the agreement to the policy yet. That must
be added first, and switching it on needs a separate decision of the project owner.

In development and preview, `POST` takes exactly `text` and `clientRequestId` (a UUID, version 4). While a result is kept,
a repeated request with the same two values starts no second check. The answer is one JSON object per line, each with
`v: 2` and a `type`: `accepted` (with `checkId` and `resultToken`), `ping` every 10 seconds, then `result` or `error`.

- **`result`** holds `contract` (`rufact-check-v2`), `checkId`, `createdAt`, `analysis` (the answer that the website
  gets) and `findings` (finer words for each claim, see [VERIFICATION.md](VERIFICATION.md)). The types are in
  `src/modules/verification/domain/contract.ts`.
- **`GET /api/v2/check/{id}`** needs the token in `X-RuFact-Result-Token`. It answers `status` (`running`, `done` or
  `failed`) and, when done, `result`. A result is kept for one hour by default (`VERIFY_RESULT_TTL_SECONDS`).
- **`DELETE /api/v2/check/{id}`** needs the same token. It answers `202` `cancelling` for a running check and `deleted`
  for a finished one.

## Rules for a new route

- Ask `currentSession` (`src/modules/account/server/current-session.ts`) who is signed in, and name the kind of request
  so that it is counted. Do not read the cookie yourself: its signature stays valid after the sign-in was ended.
- A route that processes a text or a file, saves or sells something checks the agreement directly after the origin. An
  admin route starts with `adminRequest`. The tests that guard both rules are in [ADMIN.md](ADMIN.md).
- Every new path to the database needs a daily limit, see [SECURITY.md](SECURITY.md). A new way to an invoice gets a
  daily budget of its own in `rateLimitInvoice` (`src/platform/rate-limit.ts`), so that it cannot use up the others.
- `/holidays.json` must not depend on cookies or request headers, because one stored file is served to everybody.
