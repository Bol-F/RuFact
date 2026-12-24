# Architecture

This document describes how the code of RuFact is divided, which part may use which, and what a change must not break.
It is for people who read or change the code.

## System map

RuFact is one Next.js application, divided into modules, and one small Python service, the ML service. There are no
other services.

```mermaid
flowchart LR
  browser[Browser] --> app["src/app: pages and API routes"]
  telegram[Telegram] -- webhook --> app
  app --> modules["src/modules: features"]
  modules --> redis[("Upstash Redis: limits, accounts, counters")]
  modules --> tavily[Tavily web search]
  modules --> gemini[Google Gemini]
  modules --> tables[Official tables]
  modules --> botapi[Telegram Bot API]
  modules -. "wording only" .-> ml["ML service in ml/"]
```

| Part | Runs on | Needed for |
| --- | --- | --- |
| Next.js application | Vercel, Node.js runtime | Everything a visitor sees, the bot and the API |
| ML service (`ml/`) | Render, Docker | The wording rating of Russian and English texts sent without a source check; an optional wording check for Uzbek, off by default |
| Upstash Redis | Upstash | Limits, accounts, history, bot state, payments, counters |

The application stays one deployable unit on purpose: a check needs one shared deadline, one budget and one set of rules.
A queue, a relational database, an asynchronous check API and a public archive of checks are not implemented.

## Path of a check

1. `src/app/api/analyze/route.ts` guards the request: origin, agreement, limits, content type, size, fields.
2. `src/modules/verification/application/resolve-analysis.ts` chooses the way. Exact arithmetic comes first. A source
   check follows for an Uzbek text, and for any other text when the client asks for it. The website asks for it whenever
   the providers are configured. The wording model rates only a Russian or English text without a source check.
3. `src/modules/verification/server/source-check.ts` tries the official rate table, which costs no search. Then it counts
   the check against the limits.
4. `src/modules/verification/application/check-engine.ts` runs the check: search, comparison by a model, and code rules.
   It may add a second look at a "false" result and one more search in another language.
5. The server computes the label from the claims. After the answer, it writes counters without any text.
6. `src/modules/verification/client/read-analysis.ts` reads the answer in the browser and refuses an invalid one. An
   invalid source result is never repaired; the page says that the source check did not finish.

The bot (`src/modules/telegram/server/telegram.ts`) uses the same table answer, the same limit gate and the same engine.
So does the API v2, `/api/v2/check`. It is off by default and never runs in production.

The engine reaches the outside world only through ports. A port is an interface that the engine declares and that other
code fills. `src/modules/verification/application/ports.ts` declares them, and `src/modules/verification/server/check.ts`
connects them to the adapters in `infrastructure/`. Tests keep these adapters and replace the network (`fetchImpl`).

[VERIFICATION.md](VERIFICATION.md) explains the steps and rules, and [API.md](API.md) the requests and answers.

## Folders in src

| Folder | Content |
| --- | --- |
| `src/app` | Pages, API routes, error pages and global styles. A route is thin: it combines `server` code of the modules |
| `src/modules/<module>/<layer>` | The features |
| `src/platform` | Technical code without a feature: Redis client, limits, work after the answer, HTTP helpers |
| `src/shared` | Small code without a feature that every module may use: dates, languages, names |
| `src/shared/ui`, `src/shared/client` | The part of `src/shared` that needs React or a browser |

### Modules

| Module | Purpose |
| --- | --- |
| `account` | Sign-in through Telegram, session cookie, saved history, avatars, daily limits |
| `activity` | Records of agreement, visits and actions |
| `admin` | The `/admin` panel: accounts, holidays and log |
| `api-docs` | One description of the public API; `/api-docs` and `/openapi.json` are made from it |
| `billing` | Voluntary support and paid plans in Telegram Stars |
| `chat` | The helper that explains RuFact |
| `documents` | Text extraction from uploaded files |
| `feedback` | The window that prepares a public GitHub issue; it does not add the checked text |
| `holidays` | Holiday calendar, schedule and decorations |
| `language` | Language detection, sentences, Uzbek scripts, and rules for dates, numbers and negation |
| `mascot` | The optional panda |
| `model-info` | The `/model` page: method and measured quality |
| `privacy` | Privacy policy and agreement |
| `profile` | Settings window and `/profile` page |
| `site` | Header, footer, introduction, questions and error screens |
| `sources` | Registry of organisations, authority, preferred and excluded sites |
| `telegram` | The bot |
| `verification` | The check: engine, rules, providers, result view and the API v2 |

## Layers

A module contains only the layers that it needs. No other folder name is allowed directly inside a module.

| Layer | Content | May import |
| --- | --- | --- |
| `domain` | Rules and types | `domain`, shared |
| `copy` | Interface texts in three languages | `domain`, `copy`, shared |
| `application` | Use cases and ports | `domain`, `copy`, `application`, shared |
| `infrastructure` | Adapters: Redis, providers, Bot API | `domain`, `copy`, `application`, `infrastructure`, platform, shared |
| `server` | Entry points for routes; settings and wiring | `domain`, `copy`, `application`, `infrastructure`, `server`, platform, shared |
| `client` | Browser code without a view | `domain`, `copy`, `client`, shared, shared UI |
| `ui` | React components and their styles | `domain`, `copy`, `client`, `ui`, shared, shared UI |

`src/platform` may import platform and shared. `src/shared` may import only shared. "Shared UI" (`src/shared/ui` and
`src/shared/client`) may import shared and shared UI.

More rules:

- **The `infrastructure` of another module is private.** Use the other module through its other layers, as the table
  allows. So storage keys and provider formats can change in one place.
- `src/app` never imports `infrastructure`. Nothing in `src/modules`, `src/platform` or `src/shared` imports `src/app`.
- Two layers never import each other in a circle, also not through other modules.
- **Pure layers** are `domain`, `copy`, `application` and `src/shared` without its `ui` and `client` folders. They read
  no `process.env` and import neither `next` nor `server-only`. Only `application` may import `node:` modules. This keeps
  the rules testable without a server.
- Browser code never reaches `application`, `infrastructure`, `server` or `src/platform`, also not through other files.
  Otherwise server code or a secret could enter the browser bundle.
- A layer folder has no `index.ts`. Import the file itself, so that each dependency stays visible.
- No file or folder in `src/` has a name that `.vercelignore` lists, such as `docs`, `tests` or `scripts`. Vercel would
  leave it out, and the error would appear only there.
- In the API v2, only `src/modules/verification/server/v2/endpoint.ts` imports `server-only`. Tests can load the rest.

`tests/helpers/architecture.mjs` holds the import table. The tests in `tests/unit/architecture` enforce every rule above,
without any listed exception. Run them with:

```bash
npm run test:unit -- architecture
```

## Imports

- Inside a module, use a relative path: `../domain/analysis.ts`.
- Across modules, and for platform and shared code, use the alias: `#src/platform/redis.ts`.
- Always write the file extension. Node runs the same files in the unit tests without a build step.
- `#ml-artifacts/` points to `ml/artifacts/`, where the `/model` page reads the measured results.

## Where to put a new file

| New code | Place |
| --- | --- |
| A rule or type without input or output | `domain` of its module |
| A text for visitors | `copy` of its module, in Uzbek, Russian and English |
| A use case that needs storage or a provider | `application`, with a port; the adapter goes to `infrastructure` |
| Reading settings or a session, or connecting parts | `server` |
| Browser storage or a request from the browser | `client` |
| A component | `ui`; `src/shared/ui` only if several modules need it and it knows no feature |
| A page or an API route | `src/app`, thin, with the work in a module |
| A limit, a Redis helper or an HTTP helper | `src/platform` |
| A unit test | `tests/unit/<module>/<name>.test.mjs` |

Start a new module only for a new feature with rules or data of its own.

## Tests, scripts and data

| Path | Content |
| --- | --- |
| `tests/unit/<module>` | Unit tests, run by Node. `architecture`, `platform` and `tooling` are not modules but have folders too |
| `tests/e2e` | Browser tests with Playwright, on a desktop and a phone size, with accessibility checks |
| `tests/fixtures`, `tests/helpers` | Example texts; replacements for providers, Redis and the network |
| `scripts` | Command-line tools. The [README](../README.md) lists the npm commands |
| `data/registry` | One YAML file for each organisation; built into the code |
| `data/facts/histories.json` | Facts approved by reviewers; the site loads the file. It is empty at present |
| `data/eval` | Evaluation claims and results; see [EVALUATION.md](EVALUATION.md) |
| `data/review` | Drafts for reviewers; the site does not load them. See [the review guide](../data/review/README.md) |
| `ml` | The ML service; see [ml/README.md](../ml/README.md) |

- The first import of every unit test is `tests/helpers/no-network.mjs`. It blocks and reports any network access.
- A `*.test.mjs` file elsewhere under `tests/` would never run, so a test forbids it.
- Two files are generated. Change their source and rebuild; never edit them by hand:
  - `src/modules/language/domain/detection/text-language-model.ts`: `npm run build:language-model`
  - `src/modules/sources/domain/registry/registry.generated.ts`: `npm run build:registry`

## Interface conventions

- **Languages.** The interface exists in Uzbek (Latin script, the default), Russian and English. The browser remembers
  the choice. Every visible text needs all three. A search uses the language of the text; the language of the interface
  counts only when the language of the text is unknown. When work must be ordered, the owner's priority is Uzbek, then
  English, then Russian.
- **Themes.** System, light or dark. The theme never depends on the language. Colours are tokens in
  `src/app/globals.css`, with a light and a dark value; the few colours on the navy band have one value for both. A small
  script sets the theme before the first paint.
- **Reading settings.** Three text styles and three text sizes.
- **Navy band.** A page has one navy band, at the top. It holds the header and the introduction or page title. Content
  sits on light sheets below it. `/chat` is a work screen and has no title band.
- **Girih star.** An eight-pointed star (`src/shared/ui/GirihStar.tsx`) marks verdicts and claims. It is decoration and is
  hidden from screen readers; the words carry the meaning.
- **Claim states** differ by words, icon and line style, not only by colour.
- **Results.** `src/modules/verification/ui/view-model/verdict-presentation.ts` turns a result into words. The page never
  shows the internal labels `REAL`, `FAKE` and `UNSURE`, and never a percentage for truth.
- **Panda.** Off until the visitor adds it in the settings. It does not appear on `/chat`.
- **Holiday decorations.** On by default; a visitor can switch them off. They stay behind the text, take no clicks and
  respect reduced motion. They do not appear on `/chat`, and on `/admin` only as a preview. [ADMIN.md](ADMIN.md) covers
  the calendar.
- **Optional parts** are wrapped in `src/shared/ui/Optional.tsx`. If their file fails to load, the page still works.
- **Input.** Enter starts a check, and Shift+Enter adds a line. Main controls are at least 44 pixels high on a phone, and
  pages work from a width of 320 pixels.

### Libraries left out on purpose

| Not used | Reason |
| --- | --- |
| Service worker (offline mode) | A check needs the network, and an old cached page could mislead |
| Component library | The native `<dialog>` and own components are enough; a second visual system would compete with them |
| Libraries for requests, state and forms | The browser makes a few simple requests |
| Translation library | The own dictionaries work; choosing the language by cookie would make every page dynamic |
| Schema library in the browser | It adds weight to every page; `read-analysis.ts` checks the answers |

The fonts are Onest for the interface and Literata for the serif reading style.

## Invariants

A change must keep each of these. The linked document explains the rule.

| Invariant | Reason | Details |
| --- | --- | --- |
| One engine and one set of evidence rules serve the site, the bot and the API v2, in all languages | With two engines, a fix in one misses the other | [VERIFICATION.md](VERIFICATION.md) |
| An Uzbek text is checked only against sources; `useGemini: false` does not change that | No model rates Uzbek texts, and a model of another language would mislead | [VERIFICATION.md](VERIFICATION.md) |
| A failure is never a verdict | "Could not check" is not "false" | [VERIFICATION.md](VERIFICATION.md) |
| A wording rating is never shown as a fact and never runs beside a source check | Wording says nothing about truth | [ml/MODEL_CARD.md](../ml/MODEL_CARD.md) |
| Links come only from the search, official tables or reviewed facts; code checks quotations; the server computes the label | A model can invent links, quotations and conclusions | [VERIFICATION.md](VERIFICATION.md) |
| Server, browser reader and API description change together | The reader refuses an answer that it does not know | [API.md](API.md) |
| Guards run before any paid work, in the order of the route | A refused request must cost nothing | [SECURITY.md](SECURITY.md) |
| In production, no Redis means 503, not free access | Without limits, one visitor could use up the budget | [SECURITY.md](SECURITY.md) |
| Secrets stay on the server; no `NEXT_PUBLIC_` name; no text or key in a log | A browser bundle and a log are readable by others | [SECURITY.md](SECURITY.md) |
| Texts are saved only for an account that agreed | The visitor decides | [SECURITY.md](SECURITY.md) |
| The bot handles payments before messages and message limits; the server decides the amount | A paid order must not be lost or changed | [PAYMENTS.md](PAYMENTS.md) |
| The bot checks only what a person sends or forwards; it does not collect channels | Telegram's terms, as read on 13 December 2026, forbid using collected data for AI | [TELEGRAM.md](TELEGRAM.md) |
| The chat explains the site and never judges a fact | Facts need the evidence rules | [AI_CHAT.md](AI_CHAT.md) |

Settings and deployment are in [OPERATIONS.md](OPERATIONS.md). Training is in [ml/TRAINING.md](../ml/TRAINING.md).
