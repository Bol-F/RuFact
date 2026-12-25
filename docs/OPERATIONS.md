# Operations

How to run, configure, deploy, check and watch RuFact, and what to do when a part of it does not work.

## The parts and where they run

| Part | Runs on | Needed for | Defined in |
| --- | --- | --- | --- |
| Site: pages, API routes and the Telegram webhook (Next.js) | Vercel | everything | `vercel.json`, `next.config.ts`, `.vercelignore` |
| Database (Upstash Redis, over HTTPS) | Upstash | limits, accounts, bot, payments, holidays, counters; required in production | settings only |
| ML service (FastAPI in Docker) | Render, free plan, Frankfurt | the wording rating of Russian and English texts, only when a caller asks for no source check | `render.yaml`, `ml/Dockerfile` |
| Tavily, Gemini | external | the web search; judging the sources and the chat | settings only |
| Telegram Bot API | external | the bot, signing in, Stars payments | `scripts/setup-telegram.mjs` |

- Browsers talk only to the site. They never reach the ML service, Tavily, Gemini or Redis.
- The source check and the bot do not depend on the ML service. When it is down, only the wording rating is missing.
- The service in `vercel.json` is called `rufact-ml-api`, like the ML service on Render, but it is the Next.js site.
- `.vercelignore` keeps tests, scripts, documents and the Python code out of the site's upload. `data/` and the
  `metrics.json` files in `ml/artifacts` must stay in it, because the build reads them.

How the parts work together: [ARCHITECTURE.md](ARCHITECTURE.md).

## Local start

Needed: Node.js 22 or newer (CI uses 22), Python 3.12 and [uv](https://docs.astral.sh/uv/).

1. Install the dependencies and make the local settings file:

   ```bash
   npm ci
   uv sync --project ml
   cp .env.example .env.local
   ```

2. Put a random value of at least 32 bytes into `ML_API_JWT_SECRET` in `.env.local`, for example from
   `openssl rand -base64 48`. The site and the ML service both read this file.
3. Start `npm run dev:ml` and `npm run dev` in two terminals, both from the repository root.
4. Open <http://localhost:3000>. The documentation of the ML service is at <http://127.0.0.1:8000/docs>.

Without Redis, limits, ended sign-ins, holidays and the bot's state are kept in the memory of the process. Saved texts,
plans and Stars need a Redis database also in development. Without `GEMINI_REVIEW_ENABLED=true` and both provider keys the
page can only rate the wording of Russian and English texts and check calculations; an Uzbek text gets "check unavailable".

## Settings

All settings are server-only. Never give one the prefix `NEXT_PUBLIC_`. `.env.example` lists them with comments. On Vercel
a changed setting reaches only new deployments, and some pages (`/` among them) hold the settings of their build. So
redeploy after each change.

"Exactly `true`" means lower case; the other switches also accept `TRUE`. A limit that is not a positive whole number means
the default, unless the table says otherwise. Write digits only: `10.5`, `10x` and `1e3` also mean the default.

The code also reads `NODE_ENV`, `VERCEL`, `VERCEL_ENV`, `NEXT_PHASE` and `CI`. Next.js, Vercel or GitHub sets them; do not
set them yourself. "In production" below means `NODE_ENV=production`: also a Preview, and a build started with
`npm run start`. The API v2 looks at `VERCEL_ENV` and `RUFACT_ENV` instead, the ML service at `RUFACT_ENV`.

### What each part needs

| Part | Needs | More |
| --- | --- | --- |
| Any check in production | Redis, `RATE_LIMIT_HASH_SECRET` | [SECURITY.md](SECURITY.md) |
| Source check | `GEMINI_REVIEW_ENABLED`, `GEMINI_API_KEY`, `TAVILY_API_KEY` | [VERIFICATION.md](VERIFICATION.md) |
| Chat | `GEMINI_REVIEW_ENABLED`, `GEMINI_API_KEY` | [AI_CHAT.md](AI_CHAT.md) |
| Wording rating | `ML_API_URL`; `ML_API_JWT_SECRET` on both sides | [ml/README.md](../ml/README.md) |
| Bot | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_WEB_APP_URL`, Redis, `RATE_LIMIT_HASH_SECRET` | [TELEGRAM.md](TELEGRAM.md) |
| Signing in | `SESSION_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, Redis; in BotFather `/setdomain` with the site's domain | [ADMIN.md](ADMIN.md) |
| Saved texts and chats | signing in, and `HISTORY_ENABLED` | [ADMIN.md](ADMIN.md) |
| Admin panel | signing in, and `ADMIN_TELEGRAM_IDS` with the number that `/account` shows | [ADMIN.md](ADMIN.md) |
| Records of visits | signing in, the three `PRIVACY_*` settings, and a passed `check:records` (step 3 of the database deployment) | [ADMIN.md](ADMIN.md) |
| Voluntary support | `SUPPORT_STARS_ENABLED`, `SUPPORT_CONTACT_URL`, bot token, webhook secret, Redis, `RATE_LIMIT_HASH_SECRET`; the owner's approval and a test without real money | [PAYMENTS.md](PAYMENTS.md) |
| Paid plans | signing in, `PLANS_ENABLED`, `PAID_DAILY_MAX_REQUESTS`, `SUPPORT_CONTACT_URL`, webhook secret, `RATE_LIMIT_HASH_SECRET`; a decision on the open questions about limits | [PAYMENTS.md](PAYMENTS.md) |

### Database and hashing

| Name | Default | Accepted | What it does |
| --- | --- | --- | --- |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | none | address and read/write token | the database |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | none | the same | names from the Vercel Marketplace; read when one of the two names above is absent or empty. Address and token always come from the same pair |
| `RATE_LIMIT_HASH_SECRET` | none | 32 characters or more in production | keyed hash of addresses and bot users in the keys |
| `RATE_LIMIT_NAMESPACE` | `rufact` | letters, digits, `_`, `-`, up to 48 | first part of every key; changing it leaves accounts, plans and payment records behind |
| `PROVIDER_BUDGET_NAMESPACE` | value of `RATE_LIMIT_NAMESPACE` | the same | first part of the common counters (searches a day, credits a month, chat answers a day). One value for all deployments that share the provider accounts |

### Source check and chat

| Name | Default | Accepted | What it does |
| --- | --- | --- | --- |
| `GEMINI_REVIEW_ENABLED` | off | `true` | switches on the source check and the chat |
| `GEMINI_API_KEY`, `TAVILY_API_KEY` | none | keys | Gemini judges and answers in the chat, Tavily searches |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | also `gemini-3.8-flash`; any other value means the default | the main judge, and the second model of the chat |
| `SECOND_SEARCH_ENABLED` | on | `false` switches it off | one more search in another language for a text without a verdict |
| `UZBEK_STYLE_CHECK` | off | `true`; also needs `ML_API_URL` | asks the ML service for warnings about the wording of Uzbek texts, never for a verdict |
| `RUFACT_REFERENCE_CONTACT` | none | `https` address or e-mail, up to 120 characters | contact in requests to Uzbek Wikipedia; only `scripts/evaluate-claims.mjs` makes them |

### Limits

| Names | Default | Counts |
| --- | --- | --- |
| `RATE_LIMIT_MAX_REQUESTS` in `RATE_LIMIT_WINDOW_SECONDS` | 10 in 60 | checks and chat questions together, for each address |
| `EXTRACT_RATE_LIMIT_MAX_REQUESTS` in `EXTRACT_RATE_LIMIT_WINDOW_SECONDS` | 4 in 60 | file uploads, for each address |
| `INTERNET_RATE_LIMIT_MAX_REQUESTS` in `INTERNET_RATE_LIMIT_WINDOW_SECONDS` | 5 in 300 | source checks, for each address or bot user |
| `INTERNET_DAILY_MAX_REQUESTS` | 30 | searches a day for everybody without a plan; a second search counts too |
| `INTERNET_MONTHLY_MAX_CREDITS` | 950 | search credits a calendar month, plan holders included. `0` stops every search, and so does a value that is not a whole number of up to seven digits |
| `CHAT_RATE_LIMIT_MAX_REQUESTS` in `CHAT_RATE_LIMIT_WINDOW_SECONDS` | 5 in 300 | chat answers that need the model, for each client |
| `CHAT_DAILY_MAX_REQUESTS` | 100 | the same a day, for the site and the bot together |

The limits a day for one address, account or bot user (200 checks and questions, 150 files, 100 bot messages and others)
are fixed in the code. They protect the database allowance: [SECURITY.md](SECURITY.md).

### Telegram, accounts and records

| Name | Default | Accepted | What it does |
| --- | --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | none | token from BotFather | the bot, the signature of a sign-in, Stars |
| `TELEGRAM_WEBHOOK_SECRET` | none | 32–256 letters, digits, `_`, `-` | proves that an update comes from Telegram; `node scripts/setup-telegram.mjs secret` makes one |
| `TELEGRAM_WEB_APP_URL` | `https://rufact.vercel.app` | `https` address of the site without a path | the bot's links; the webhook registration |
| `TELEGRAM_FORWARD_ORIGIN_ENABLED` | off | `true` | names the reviewed channel that a forwarded post comes from |
| `TELEGRAM_BOT_USERNAME` | none | 5–32 characters, `@` allowed | the bot that signing in opens |
| `SESSION_SECRET` | none | 32 characters or more | signs the sign-in cookie, encrypts stored account data |
| `HISTORY_ENABLED` | off | exactly `true` | saves texts and chats of accounts that agreed; shows the sign-in button in the header |
| `ADMIN_TELEGRAM_IDS` | nobody | up to 10 numeric IDs with commas; one malformed entry empties the list | who may open `/admin` |
| `PRIVACY_OPERATOR`, `PRIVACY_CONTACT`, `PRIVACY_DATABASE_COUNTRY` | none | 2–120 characters; e-mail or `https` address; two capital letters | who answers for the data, how to reach them, country of the database. All public on `/privacy` |

### Payments

| Name | Default | Accepted | What it does |
| --- | --- | --- | --- |
| `SUPPORT_STARS_ENABLED` | off | exactly `true` | new invoices of the support page and the bot |
| `SUPPORT_CONTACT_URL` | none | public `https` address without a port, up to 500 characters | payment help; support and plans stay off without it |
| `SUPPORT_RATE_LIMIT_MAX` in `SUPPORT_RATE_LIMIT_WINDOW_SECONDS` | 5 in 600 | positive numbers | invoice requests of one client; plans count too |
| `SUPPORT_DAILY_LIMIT` | 100 | positive number; `0` means 100, not "off" | invoices a day for each of the support page, the plans and the bot |
| `SUPPORT_WALLET_ENABLED` | off | none | reserved; no value switches anything on |
| `PLANS_ENABLED` | off | exactly `true` | sells plans, and starts the free limit in the last row |
| `PAID_DAILY_MAX_REQUESTS` | 0 | 1–100,000 | searches a day for all plan holders together; 0 keeps plans off |
| `FREE_DAILY_CHECKS` | 3 | 1–10,000 | free source checks a day for one client while plans are on |

### API v2

`/api/v2/check` answers `404` unless it is switched on, and always in production. On Vercel it can work only in Preview.

| Name | Default | Accepted | What it does |
| --- | --- | --- | --- |
| `VERIFY_V5_ENABLED` | off | `true` | switches the [API v2](API.md) on; it also needs Redis |
| `VERIFY_RESULT_TTL_SECONDS` | 3600 | 60–86,400 | how long a result can be fetched again |
| `VERIFY_RESULT_RATE_LIMIT_MAX` in `VERIFY_RESULT_RATE_LIMIT_WINDOW` | 30 in 60 | up to 600 in 10–3600 | reads of a result, for each address |

### ML service

| Name | Default | What it does |
| --- | --- | --- |
| `ML_API_URL` (site) | none | full address with `/predict`. Empty: no ML service. In production it must be `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`; any other address counts as empty |
| `ML_API_JWT_SECRET` (site and service) | none | the shared secret, 32 bytes or more |
| `RUFACT_ENV` | `development`; `production` in the image | `production` hides the API documentation. The site reads it too: `production` keeps the API v2 off |
| `RUFACT_API_DOCS_ENABLED` | off | `true` shows `/docs` in production |
| `RUFACT_ALLOWED_HOSTS` | every host | host names the service answers to, with commas |
| `RUFACT_MAX_CONCURRENT_PREDICTIONS`, `RUFACT_PREDICTION_QUEUE_TIMEOUT_MS` | 4 (`render.yaml`: 2), 500 | predictions at the same time, and how long one more waits before it gets `503` |
| `RUFACT_UVICORN_LIMIT_CONCURRENCY`, `RUFACT_UVICORN_BACKLOG`, `PORT` | 16, 64, 8000 | server limits and port; only the image reads them. The host sets `PORT` |
| `RUFACT_MODEL_PATH` or `RUFACT_RU_MODEL_PATH`, `RUFACT_EN_MODEL_PATH` | files in `ml/artifacts` | other places for the models; the image sets the first and the third |
| `RUFACT_MODEL_SHA256` or `RUFACT_RU_MODEL_SHA256`, `RUFACT_EN_MODEL_SHA256` | none | a checksum that the model's manifest must also name |
| `RUFACT_UZ_MODEL_PATH` | none | a draft Uzbek wording model. Loading a joblib file runs code in it: name only a file you built yourself |

### Browser tests

The tests read these from the shell, not from `.env.local`.

| Name | What it does |
| --- | --- |
| `PLAYWRIGHT_PORT`, `PLAYWRIGHT_CHANNEL` | port of the test site (3000 by default); an installed browser, such as `chrome`, instead of the downloaded one |
| `PLAYWRIGHT_USE_START=1` | tests the production build. Needs `npm run build` before, and a real Redis |
| `SUPPORT_STARS_E2E=1` | support page with a made-up bot and database; requests for invoices are intercepted |
| `RUFACT_CONFIGURED_SOURCES_E2E=1`, `LIVE_GEMINI_E2E=1` | the first expects a site with configured providers; the second asks the real providers, spends their quota and uses the configured Redis |
| `CAPTURE_QA=1` | saves screenshots `rufact-*.png` in the temporary folder of the system |

## Deployment

Order: database, ML service, site, webhook. Make every secret by itself, never reuse one from development or CI, and never
commit one.

### 1. Database

1. Create a Redis database at Upstash, directly or through the Vercel Marketplace. It must know the command `HSETEX`
   (Redis 8), which gives each record an end of its own.
2. Note its address, the read/write token and its country.
3. With address and token in `.env.local`, run `npm run check:records -- --live-redis`. It must print `"status":"passed"`.

### 2. ML service on Render

1. Create a Blueprint from the repository. `render.yaml` describes the service: Docker, free plan, health check `/health`,
   and a new deployment from `main` only after the GitHub checks pass.
2. Enter `ML_API_JWT_SECRET` when Render asks for it. The other settings are in the file.
3. Check the service. Replace the host name:

   ```bash
   curl https://YOUR-ML-HOST/health
   curl -X POST https://YOUR-ML-HOST/predict
   ```

   `/health` must show `"ready": true` and both `tfidf-word-char-logreg-ru-v2` and `tfidf-word-char-logreg-en-v2`.
   `/predict` without a token must answer `401`; `503` means that the secret is missing or too short.

For the container smoke test, or on another host, start the same image and check it in the same way:

```bash
docker build --pull -t rufact-ml:2 ./ml
docker run --rm --env-file .env.ml.local -p 8000:8000 rufact-ml:2
```

`.env.ml.local` needs `ML_API_JWT_SECRET` and `RUFACT_ALLOWED_HOSTS`. Add `127.0.0.1` to the hosts, or the health check
inside the image is refused. Do not name the file `.env.production.local`: Next.js would read it too. The image runs without
root rights. The service compares the SHA-256 of both models when it starts, and does not start when one is wrong.

### 3. Site on Vercel

1. Connect the GitHub repository as a Next.js project.
2. Add the settings for Production and for Preview separately. Preview needs Redis and `RATE_LIMIT_HASH_SECRET` too. Give
   it its own `RATE_LIMIT_NAMESPACE`, and the `PROVIDER_BUDGET_NAMESPACE` of Production when both share provider accounts.
3. Keep Deployment Protection on. Earlier deployments stay reachable at their own addresses, with the settings of their
   build and the same database.
4. Deploy. With the Git integration each push makes a Preview. `vercel promote DEPLOYMENT_URL` turns a checked deployment
   into the production site. Nothing in the repository makes Vercel wait for the GitHub checks.

### 4. Webhook

With the same three Telegram settings in `.env.local` and on the deployed site, run the commands below. `register` first
asks the site whether it knows the secret, then sets the commands and the webhook.

```bash
npm run telegram:setup -- register
npm run telegram:setup -- status
```

### The secret between the site and the ML service

The site signs each request to `/predict` or `/uz-check` with `ML_API_JWT_SECRET`: a token for 30 seconds, bound to one
endpoint and to the exact body. The service accepts each token once. It knows only one secret at a time, so change the value
on both sides together. Until both have it, the wording rating is missing; source checks are not affected.

### Optional firewall rule

A refused request still costs a Vercel function call; only a [firewall rule](https://vercel.com/docs/vercel-firewall)
prevents that. The free plan has one rule with a limit for each address (checked on 2026-12-24). Log first, watch real
traffic, then limit: many people can share the address of a mobile operator or a school. Leave out `/api/telegram/webhook`,
because all bot messages come from Telegram's addresses. A first rule that only logs, in the linked Vercel project:

```bash
vercel firewall rules add "Observe analyze traffic" \
  --condition '{"type":"path","op":"eq","value":"/api/analyze"}' \
  --condition '{"type":"method","op":"eq","value":"POST"}' \
  --action log --yes
vercel firewall diff
```

This makes a draft. `vercel firewall publish` puts it into production; that is the owner's step, and no script does it.

## Free-plan limits

| Service | Limit | How the design respects it |
| --- | --- | --- |
| Upstash | 500,000 commands and 10 GB a month (checked 2026-12-24) | daily limits in the code; a refusal on a used-up day costs no command |
| Tavily | 1,000 credits a month | one credit for a search, two at most for a check, 30 searches a day, 950 credits a month for everything together |
| Gemini | 500 requests a day for each model (as of December 2026); starts again at midnight Pacific time | the backup judge and the chat use another model, which has its own limit |
| Vercel | 1,000,000 function calls a month (checked 2026-12-24) | `/holidays.json` comes from the CDN; most pages call no API route for a visitor without a sign-in |
| Render | an idle instance sleeps after 15 minutes and needs about a minute to wake (noted in December 2026) | only the wording rating waits for it, for 8 seconds at most |

- The monthly counter sees only the searches of the site and the bot. Measurements spend credits beside it and share the
  Gemini key, so watch the providers' dashboards too. Raise `INTERNET_MONTHLY_MAX_CREDITS` only with the Tavily plan.
- When the Upstash allowance is used up, checks, signing in, plans and history stop until the next month.
- **Open decision of the owner: free or paid plans.** By its terms, read on 13 December 2026, Vercel's free plan is only for
  personal, non-commercial use, and payments in Stars may make the project commercial. That is a question for a lawyer.
  The free Gemini plan has conditions too: see [SECURITY.md](SECURITY.md#agreement-records-and-retention). Read the
  present terms before payments are switched on.

## Checks before a release

```bash
npm ci
uv sync --project ml --frozen
npm run check
npx playwright install chromium
npm run test:e2e
npm audit --omit=dev
docker build --pull -t rufact-ml:2 ./ml
```

- `npm run check` runs the secret scan, types, lint, unit tests, the Lua scripts of the plans, the site's build, and lint
  and tests of the ML service. It calls no paid service. CI runs it and the browser tests for each pull request and each push to `main`.
- To audit the Python packages of the image, write their list with
  `uv export --project ml --frozen --no-dev --no-emit-project -o runtime-requirements.txt`, check it with `pip-audit`, and
  delete the file. Known findings: [SECURITY.md](SECURITY.md).
- Run `npm run check:gemini` when the providers or their keys changed. It spends quota.

A release is ready when CI is green for that commit, the image builds and becomes healthy, Redis and
`RATE_LIMIT_HASH_SECRET` are set for Production and Preview, and a Preview works on a computer and a phone.

## Checks after a release

1. The ML service passes the checks from its deployment step.
2. `POST /api/analyze` without the agreement cookie answers `428`. After the tick a check works on a computer and a phone,
   and a verdict from the web comes with a link that opens.
3. The 11th check from one address within a minute answers `429` with `Retry-After` (at the default 10 in 60 seconds).
4. Pages send `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff` and
   `X-Frame-Options: DENY`. The browser's developer tools show no secret, no key and no address of the ML service.
5. Error answers hold no stack trace and no text of a provider. `/model` names its measurements with their limits.
6. `/privacy` names the operator and the country when recording is on. Without a sign-in `/admin` says "page not found",
   and `/api/admin/holidays` answers an empty `404`.
7. `/holidays.json` holds no Telegram ID and no holiday that is switched off. One added for today shows within five minutes.
8. `npm run telegram:setup -- status` shows the right address and no error. The bot answers a short claim with links.

## Diagnostic commands

All of them read `.env.local`; Node.js stops with an error when that file does not exist.

| Command | What it does | Cost and effect |
| --- | --- | --- |
| `npm run check:gemini` | one search and one judgement of a fixed harmless sentence; prints a summary without the key | one Tavily credit, one Gemini request |
| `npm run check:records -- --live-redis` | tries agreement, visits, history, sign-ins and deletion on the real database | made-up people under a random name; removes its keys |
| `npm run check:support -- --live-redis` | tries the payment records on the real database; no Telegram call, no invoice | five made-up keys for at most five minutes; removes them |
| `npm run telegram:setup -- status` | bot name, webhook address, pending updates, last error | reads only |
| `node --env-file=.env.local scripts/read-telemetry.mjs 7` | the counters of the last 7 days, at most 35 | reads only |

Without `--live-redis` the two database commands print `"status":"skipped"`. They accept only an `https` address that ends
in `.upstash.io`. They prove that the database in `.env.local` works, not that Vercel has the same settings.

## Monitoring

Watch the answer and the time of `/health`, the memory and CPU of the container, the share of `429` and `503` on
`/api/analyze`, the allowances left at Tavily, Upstash and Google, and the pending updates of the bot.

A failed source check still answers `200`: the result says "unavailable" with a reason. Only the counters show how often
that happens. They are in one Redis hash a day, `<namespace>:telemetry:<YYYY-MM-DD>`, kept for 35 days and written after the
answer is sent. They hold numbers and fixed names only: no text, query, quotation, address or key.

| Counter | Counts |
| --- | --- |
| `check` | whole checks as `<web, bot or api>-<language>-<verdict>`, for example `web-uz-cyrl-unsure`; a failed one ends in `-unavailable` |
| `search`, `second-search` | searches by outcome: `ok` or a verdict, the reason of a failure, `paused`, `no-credit` |
| `gemini`, `second-judge` | the judge by outcome, `backup-` for the backup model; the second look at a "false" |
| `official` | what each official table answered, for example `cbu-rate-found` |
| `credits`, `tokens-in`, `tokens-out` | amounts spent |
| `refused`, `coverage` | answers of the judge that the code refused, by reason; how much of a text the claims covered |

The first four rows also hold the time spent. The server log has short messages without data, such as "Recording an action
failed." or "A Telegram update was too large and was skipped."

## Rollback and switches

`vercel rollback` brings the previous production deployment of the site back. For the ML service redeploy an earlier commit
on Render, or keep the previous image tag on another host. Consider the stored data first; a new release is often safer:

- A release from before the account records (24 December 2026) does not know today's sign-in cookie or the list of ended
  sign-ins. People are signed out, and old sign-ins that were ended work again.
- A release with accounts but with version 1 of the privacy policy takes the present agreement for the old one. Recording
  stops, saving is off for most people, and newer texts are not shown but still end on time. An account deleted in such a
  release leaves its last address and device, encrypted, in `<namespace>:people:last` for up to 30 days. Such a release
  also shows no calendar holidays and no newer decorations.
- A release whose webhook ignores payments must not run while invoices are open.

Most faults need only a switch and a redeploy:

| To stop | Set |
| --- | --- |
| source checks and the chat's model | `GEMINI_REVIEW_ENABLED=false` |
| every web search; only second searches | `INTERNET_MONTHLY_MAX_CREDITS=0`; `SECOND_SEARCH_ENABLED=false` |
| new support invoices; new plans | `SUPPORT_STARS_ENABLED=false`; `PLANS_ENABLED=false`. Keep the bot, webhook and Redis for late payments and refunds |
| recording | remove one `PRIVACY_*` setting |
| the admin panel | empty `ADMIN_TELEGRAM_IDS`. Holidays added in the panel stay, so switch them off there first |

What a new secret changes (after an attack or a leak see also [SECURITY.md](SECURITY.md)):

| Secret | Effect |
| --- | --- |
| `SESSION_SECRET` | signs everybody out; stored texts, records and names become unreadable. Delete the keys `<namespace>:people:*`, `<namespace>:history:avatars` and `<namespace>:history:avatars-used` |
| `RATE_LIMIT_HASH_SECRET` | counters start again; the bot forgets languages, chats and agreements, and asks everybody again |
| `TELEGRAM_BOT_TOKEN` | the bot forgets the same; plans and payment records stay. Redeploy, then run `register` again |
| `TELEGRAM_WEBHOOK_SECRET` | the bot is silent until the redeploy and a new `register` |

## Performance design

- **One deadline for a whole check.** It starts when the request arrives: 27 seconds on the site, whose function is cut at
  30, and 24.5 seconds in the bot. With under 6 seconds left no search starts, with under 3 no model is asked.
- **Parallel where nothing depends on the other.** Official tables, reviewed facts and the wording warning run beside the
  search. The judge has to wait for the search.
- **No request for each source.** The search returns up to six pages with their text. A check makes at most two searches,
  and for each at most two requests to the judge and one second look at a "false". One or two short requests write the
  second query.
- **Failing services are left alone.** After three failures in a row an instance does not ask that service for a minute and
  takes no credit for it. When the browser leaves, the requests to the ML service, Tavily and Gemini end.
- **Bounded reading.** Bodies are counted while they arrive, whatever `Content-Length` says: a check 24,000 bytes (also in
  the ML service), a chat request 32,000, a Telegram update 600,000, an answer of Tavily 256,000, of the judge or the ML
  service 128,000, of an official table 64,000. An upload may have 3 MB and 256 KB for the form around it.
- **Documents in a thread.** A DOCX is read in a thread of its own for at most 10 seconds, two at once on one server,
  so that the XML parser does not hold up other visitors. The limits are in [SECURITY.md](SECURITY.md#size-and-time-limits). A
  bundled server starts the thread in another way than the unit tests do, so `tests/e2e/body-limits.spec.ts` uploads a DOCX
  as well.
- **Redis in batches.** The bot reads its state with one `MGET`, writes a reply with one `MULTI` and cleans up with one
  `DEL`. In the unit test with a simulated transport a new source check takes 9 Redis requests instead of 18, and a chat
  turn 12 instead of 22. Limits come on top.
- **ML service.** Both models load once, and predictions run in threads behind a limit. More worker processes would each
  hold the models and their own list of used tokens. More threads did not help in a local CPU test (date and size not
  recorded), so keep the limit until load is measured in production. The list of model words is built once. Median
  time of the model alone, 20 runs each on a development machine, reviewed on 2026-10-13: a Russian text of about 4,000
  characters 17.7 ms instead of 120.6 ms, an English one of about 5,000 characters 17.6 ms instead of 43.6 ms. Whole
  requests in production are not measured yet.

**Deliberately not cached:** verdicts, searches and chat answers. A cache would keep what people submitted, and could give
an old answer about a fact that has changed. Only public things are cached: official tables (an hour for today's rate, a day
otherwise, in memory), `/holidays.json` (five minutes) and the model's word list.

## Troubleshooting

| Sign | Cause and remedy |
| --- | --- |
| Every check answers `503`, in production or after `npm run start` | Redis or `RATE_LIMIT_HASH_SECRET` is missing, the secret is under 32 characters, or the database did not answer in time |
| `KV_REST_API_*` are set, but `check:support`, `check:records` or `read-telemetry.mjs` finds no database | an empty `UPSTASH_REDIS_REST_*` line hides them from these commands, though not from the site; delete the empty lines |
| Source checks are always "unavailable" | read the reason: `not-configured` and `search-not-configured` are settings, `search-rate-limited` is a used-up limit or credit, `rate-limited` is Gemini's quota |
| ML service answers `400` "Invalid host header" | its host name is not in `RUFACT_ALLOWED_HOSTS` |
| `/predict` answers `401` or `503` | `401`: the secrets or the clocks differ, or a token was used twice. `503`: no valid secret, or too many predictions at once |
| No wording rating although `/health` is fine | the text is not clearly Russian or English (`422`), the instance was asleep, or `ML_API_URL` is not `https` in production |
| ML service does not start, or `/health` names no English model | a model file, its manifest, its checksum or the scikit-learn version does not fit; without the English model an old image is running |
| "An agreement could not be stored." in the log | the database does not answer or does not know `HSETEX`; run `check:records` |
| Nobody can open `/admin` | one malformed entry empties `ADMIN_TELEGRAM_IDS`, or something that signing in needs is missing |
| Pending updates of the bot grow | compare the settings on Vercel, redeploy, run `register`, look at `status` |
| Browser tests stop at once with "could not be switched off: 404" | a development server already runs on port 3000, and Playwright uses it with the settings of `.env.local`. Stop it |
| With another `PLAYWRIGHT_PORT` the site does not start | Next.js allows one `next dev` in a project folder; stop the other one |
| Port 8010 is in use | a uvicorn process of an earlier test run is left; end it. The tests always start their own |
| A limit test behaves differently on one machine | settings that `playwright.config.ts` does not set still come from `.env.local` |
| A unit test fails only on time | some tests measure time and suffer from a busy machine. Run the folder alone: `npm run test:unit -- language` |
| `npm run build` fails on fonts | it downloads them from Google and needs a network |
