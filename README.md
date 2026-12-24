# RuFact

RuFact checks the factual claims in a text against sources found on the web. It works in Uzbek, Russian and English,
on a website and in a Telegram bot.

- Website: <https://rufact.vercel.app>
- Telegram bot: <https://t.me/RuFact_bot>

## What RuFact claims and what it does not

RuFact is an independent educational project. It is not a government service.

- A result says what the sources found support, contradict or leave open. It is not proof that a text is true or false.
- Quotations and links are there so that a person can open the source. Read the original source before an important
  decision.
- When a service fails or the evidence is thin, the answer is "no conclusion". A failure is never shown as a verdict.
- The writing style of a text is never treated as evidence about its facts.

## Main features

- Checks a text of up to 5,000 characters. Uzbek is accepted in Latin and in Cyrillic script.
- Gives a result for each claim, with exact quotations and links to the pages.
- Checks an arithmetic equation such as `2+2=5` by exact calculation, without a model or a search.
- Compares official rates of the dollar, the euro and the rouble with the table of the Central Bank of Uzbekistan.
- Reads text from TXT, MD, CSV, JSON, PDF and DOCX files of up to 3 MB (a PDF of up to 40 pages). The file is not
  stored. A scanned PDF without a text layer is not recognised.
- Lets the visitor copy, download or share a report.
- Offers a Telegram bot, a chat helper that explains the site, and an HTTP API without a key (`/api-docs`).
- Offers an optional sign-in through Telegram with a saved history. A separate history in the browser needs no sign-in. It
  is off by default and keeps the last 20 texts for 30 days, without their sources.
- Can be installed as an app from the browser. There is no offline mode.

A visitor agrees to the privacy policy before the first use.

## How a check works

1. The server checks where the request comes from, the agreement, the limits, and the size and fields of the request.
2. It looks for an exact answer first: arithmetic, then the official rate table.
3. Otherwise it searches the web with Tavily. Official tables are added when they concern the claim.
4. A Gemini model names the claims and compares them with the pages found.
5. Code checks the answer of the model: quotations must stand in the source, and years, numbers and negations must
   agree. A claim that fails these rules is not confirmed.
6. If there is still no verdict and the limits allow it, one more search runs in another language. Then the server
   computes the final result.

[docs/VERIFICATION.md](docs/VERIFICATION.md) explains each step and rule.

## Accuracy

**The whole check (search, model and rules)** was measured on searches and answers saved on 21–22 December 2026, with
49 claims in each language. Right answers: Uzbek 44 of 49, Russian 44 of 49, English 44 of 49 (90% each). A claim
without a conclusion or an answer does not count as right. One of the 147 claims got a wrong verdict.

This is not the measured accuracy of the site:

- The rules were tuned on these same claims, and the test is small. The true figure may be anywhere from about 78% to
  96%.
- The choice of sites by subject and the second search for Russian and English are not included.
- An earlier version without the second search got 14 of 40 right on a separate set of Uzbek claims (21 December 2026).
- The present version has not been measured on a fresh, separate set yet.

**Two wording models** rate how a Russian or English text is written when it is sent without a source check. They do not
check facts, and no source check uses them. There is no published model for Uzbek.

| Model | Accuracy | Test set | Evaluated |
| --- | --- | --- | --- |
| Russian | 80.9% (95% interval 74.5–86.6%) | 157 external texts | 16 October 2026 |
| English | 65.1% (95% interval 62.1–67.9%) | 1,016 held-out claims | 16 October 2026 |

The `/model` page shows the same figures. [docs/EVALUATION.md](docs/EVALUATION.md) holds the method and the results of the
whole check, and [ml/MODEL_CARD.md](ml/MODEL_CARD.md) describes the two models and their limits.

## Technology

| Part | Built with |
| --- | --- |
| Website and API | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 |
| Source check | Tavily for the search, Google Gemini for the comparison, own rules in TypeScript |
| Storage and limits | Upstash Redis |
| ML service with the wording models | Python 3.12, FastAPI, scikit-learn |
| Tests | Node test runner, Playwright with axe, pytest |
| Hosting | Vercel for the website, Render for the ML service |

## Quick start

Requirements: Node.js 22 or newer with npm. The optional ML service needs Python 3.12 and
[uv](https://docs.astral.sh/uv/). The automatic checks on GitHub use Node.js 22 and Python 3.12.

1. Install the packages, create the local settings file and start the website. Then open <http://localhost:3000>.

   ```bash
   npm ci
   cp .env.example .env.local
   npm run dev
   ```

2. To check texts against sources, set `GEMINI_REVIEW_ENABLED=true`, `GEMINI_API_KEY` and `TAVILY_API_KEY` in
   `.env.local`. Without them a text gets no source-based conclusion; arithmetic still works.

3. Optional: to run the wording models, set `ML_API_JWT_SECRET` in `.env.local` to a random value of at least 32 bytes
   (for example from `openssl rand -base64 48`). Then start the service in a second terminal.

   ```bash
   uv sync --project ml
   npm run dev:ml
   ```

   The website asks this service only while the source check of step 2 is not configured.

Never commit `.env.local`. Development counts limits in memory; production needs Redis and answers 503 without it.
[docs/OPERATIONS.md](docs/OPERATIONS.md) explains the settings and the deployment.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev`, `npm run dev:ml` | Start the website (port 3000) or the ML service (port 8000) |
| `npm run build`, `npm run start` | Build and start the production version |
| `npm run check` | Secrets, types, style, unit tests, plan scripts, build and Python tests; everything except the browser tests |
| `npm run check:secrets` | Look for secrets in the files |
| `npm run typecheck`, `npm run lint`, `npm run lint:ml` | Check types, TypeScript style and Python style |
| `npm run test:unit` | Run all unit tests; `npm run test:unit -- <folder>` runs one folder |
| `npm run test:plan-scripts` | Run the Lua scripts of the paid plans in a substitute database |
| `npm run test:ml`, `npm run test:e2e` | Run the Python tests or the browser tests |
| `npm run evaluate:verify -- <file.json>` | Report on a file of independently labelled outcomes |
| `npm run build:language-model`, `npm run build:registry` | Rebuild the two generated source files |
| `npm run review:registry` | Show the review queue of the source registry |
| `npm run telegram:setup` | Show the bot status; `-- secret` and `-- register` prepare the webhook |
| `npm run check:gemini` | Make one real source check; it spends provider quota |
| `npm run check:support`, `npm run check:records` | Test the storage on the real Redis; only with `-- --live-redis` |
| `npm run train:ml`, `npm run train:ml:en` | Train the Russian or the English wording model |

The Telegram and live commands read `.env.local`. The browser tests need the Python packages and, once,
`npx playwright install chromium`.

## Repository map

| Path | Content |
| --- | --- |
| `src/app` | Pages, API routes and global styles |
| `src/modules` | The features, one folder each, split into layers |
| `src/platform`, `src/shared` | Redis, limits and HTTP helpers; small code that every module may use |
| `ml` | The ML service (Python), the training code and the model files |
| `data` | Source registry, reviewed facts, evaluation claims and review drafts |
| `tests`, `scripts` | Unit and browser tests; builds, evaluation, setup and live checks |
| `public` | App icons and pictures |
| `docs` | The documents listed below |

## Documentation

| Document | Subject |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Modules, layer rules, conventions and invariants |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | How a text is checked, and the evidence rules |
| [docs/API.md](docs/API.md) | HTTP endpoints, requests, answers and errors |
| [docs/EVALUATION.md](docs/EVALUATION.md) | How quality is measured, and the results |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Settings, deployment and daily operation |
| [docs/SECURITY.md](docs/SECURITY.md) | Threats, protections, limits and stored data |
| [docs/ADMIN.md](docs/ADMIN.md) | The admin panel, account records and holidays |
| [docs/TELEGRAM.md](docs/TELEGRAM.md) | The bot: behaviour, setup and limits |
| [docs/AI_CHAT.md](docs/AI_CHAT.md) | The chat helper and its boundaries |
| [docs/PAYMENTS.md](docs/PAYMENTS.md) | Voluntary support and paid plans in Telegram Stars |
| [ml/README.md](ml/README.md) | The ML service |
| [ml/MODEL_CARD.md](ml/MODEL_CARD.md) | The wording models: purpose, results and limits |
| [ml/TRAINING.md](ml/TRAINING.md) | Training data and training steps |
| [data/review/README.md](data/review/README.md) | How people review registry records and facts |

## Data, privacy and licences

- Search queries made from the text go to Tavily, and the text goes to Google Gemini. By its terms, Tavily may use parts of
  the queries to improve its service. On the free tier of Gemini, Google may use the data to improve its products, and
  people may read it. Do not send personal or confidential data.
- The saved history of a signed-in visitor is encrypted in storage, but the site owner can read the texts saved after the
  agreement. [docs/SECURITY.md](docs/SECURITY.md) covers stored data.
- The training data of the wording models has its own terms: KazFakeCorpus is under CC BY 4.0, Taiga is for personal and
  research use, and LIAR is for research only. The English model is a research demo and is not cleared for commercial
  use. Before any commercial use of the Russian model, review the data permissions separately.
- The repository contains no licence file, so no licence for the code is stated.
