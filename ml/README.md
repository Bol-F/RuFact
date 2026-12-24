# RuFact ML service

A small Python service (FastAPI, scikit-learn, CPU only) that rates how a text is worded. It never decides whether a
text is true.

## What it is for

The service answers two questions about style:

- `/predict`: does a Russian or English text resemble the examples labelled `REAL` or `FAKE` in the training data?
- `/uz-check`: does an Uzbek text use the wording of rumours and scams? It can warn or stay silent, nothing else.

It reads no sources and knows no facts. The verdict that RuFact shows comes from the source check, described in
[docs/VERIFICATION.md](../docs/VERIFICATION.md).

The web application calls the service in two cases only:

| Case | Endpoint | Condition |
| --- | --- | --- |
| Russian or English text, and the caller asks for no source check | `/predict` | `ML_API_URL` is set on the web side |
| Uzbek text, beside its source check | `/uz-check` | `ML_API_URL` is set and `UZBEK_STYLE_CHECK=true` (off by default) |

The Russian and English models never rate Uzbek text. They are not called beside a source check, because their label
could be read as a verdict. The website asks for a source check whenever that check is configured. If the service is
down, no other result takes its place, and source checks continue without it.

## Files

| Path | Content |
| --- | --- |
| `src/rufact_ml/main.py` | Application, endpoints, body limit, concurrency limit |
| `src/rufact_ml/auth.py` | Check of the service token |
| `src/rufact_ml/schemas.py` | Request and response formats |
| `src/rufact_ml/model.py` | Loading and verifying artifacts, language check, prediction, explanations |
| `src/rufact_ml/training.py`, `english_training.py` | Training of the Russian and the English model |
| `src/rufact_ml/uzbek_*.py` | Uzbek wording check: spelling, named signs, style model, training data |
| `artifacts/`, `artifacts/en/` | Committed Russian and English models with metrics and manifest |
| `data/synthetic/` | Invented Uzbek examples; `data/raw/` holds downloads and is not in Git |

This README is part of the Python package (`pyproject.toml`) and of the image build (`Dockerfile`), so it stays here.

## Endpoints

| Endpoint | Token | Answer |
| --- | --- | --- |
| `GET /health` | no | `status`, `ready` (true when both models are loaded), `modelVersion`, `availableModels` |
| `GET /model-info?language=ru` or `en` | no | Version, training date, evaluation and limitations of the model |
| `POST /predict` | yes | Wording rating of a Russian or English text |
| `POST /uz-check` | yes | Wording warning for an Uzbek text |
| `GET /docs` | no | Interactive API description; off in production unless enabled |

### `POST /predict`

```json
{ "text": "1 to 5,000 characters after trimming", "language": "auto" }
```

`language` is `auto` (default), `ru`, `en` or `uz`. The service detects the language itself with fixed rules about
script and common words. It answers `422` for Uzbek, for an unclear language, and when the detected language differs
from the requested one. It never falls back to the model of another language. An answer looks like this (example values):

```json
{
  "label": "FAKE",
  "confidence": 0.71,
  "explanation": "...",
  "signals": [{ "id": "model-feature-1", "title": "...", "description": "...", "tone": "risk",
                "severity": "high", "evidenceIds": ["model-feature-1-evidence"] }],
  "evidence": [{ "id": "model-feature-1-evidence", "start": 0, "end": 10, "quote": "...",
                 "signalId": "model-feature-1", "tone": "risk" }],
  "meta": { "engine": "external-model", "engineVersion": "tfidf-word-char-logreg-ru-v2",
            "externalSourcesChecked": false, "language": "ru" }
}
```

- `label` is `FAKE` when the calibrated probability of that class is at least 0.5, otherwise `REAL`.
- `confidence` is the calibrated probability of the chosen class. It is not the probability that a claim is true.
- `signals` holds at most four phrases that pushed the model to its label. They explain the model, not the facts.

### `POST /uz-check`

The body is `{ "text": "..." }` with the same length limit. The answer has four fields: `warns`, `signs` (names of the
warning signs found), `modelSure` (the optional style model is sure) and `modelLoaded`. The caller decides that the
text is Uzbek; this endpoint does not check the language. No field can say that a text is true.

### Errors

| Status | Reason |
| --- | --- |
| `400` | `Content-Length` is not a number, or the host is not in `RUFACT_ALLOWED_HOSTS` |
| `401` | The token is missing, invalid, expired, already used, or signed for another body or endpoint |
| `413` | The body is larger than 24,000 bytes, counted as it arrives |
| `422` | Invalid fields, unsupported language, or no model for the language |
| `503` | The shared secret is missing or too short, or no prediction slot became free (`Retry-After: 1`) |

## Service token

Both `POST` endpoints require a one-time JSON Web Token (JWT) signed with HMAC-SHA256. It identifies the web
application, not a visitor.

- The web application signs it with `ML_API_JWT_SECRET`, at least 32 bytes, the same value on both sides.
- It is valid for 30 seconds. The service accepts a lifetime of at most 60 seconds and a clock difference of 5 seconds.
- It is bound to the endpoint (`sub`), to the exact body (`bodySha256`) and to the header `X-Request-ID` (`jti`).
- A used `jti` is remembered in memory until the token expires, so a repeated request gets `401`.
- Every token error gives the same answer, without a reason.

The web side is `src/modules/verification/infrastructure/ml-service-auth.ts`. See also
[docs/SECURITY.md](../docs/SECURITY.md).

## Run, test and train

Needed: Python 3.12 and [uv](https://docs.astral.sh/uv/). Run every command from the repository root.

1. Install the locked dependencies: `uv sync --project ml`.
2. Put `ML_API_JWT_SECRET` (at least 32 random bytes) and `ML_API_URL=http://127.0.0.1:8000/predict` in `.env.local`.
   The service reads this file from the folder it is started in. Variables that are already set win.
3. Start the service: `npm run dev:ml`. It listens on port 8000; the API description is at `/docs`.

| Command | Purpose |
| --- | --- |
| `npm run test:ml` | Tests of the API, the committed artifacts and the training code; no dataset is downloaded |
| `npm run lint:ml` | Ruff |
| `npm run train:ml` | Train the Russian model and replace `ml/artifacts/` |
| `npm run train:ml:en` | Train the English model and replace `ml/artifacts/en/` |

Training downloads datasets and overwrites committed files. Read [TRAINING.md](TRAINING.md) first.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `ML_API_JWT_SECRET` | none | Shared secret. Without it both `POST` endpoints answer `503` |
| `RUFACT_ENV` | `development` | `production` turns the API description off; the Docker image sets it |
| `RUFACT_API_DOCS_ENABLED` | `false` | `true` turns the API description on in production |
| `RUFACT_ALLOWED_HOSTS` | empty | Accepted host names, separated by commas. Empty means no check |
| `RUFACT_MAX_CONCURRENT_PREDICTIONS` | `4` | Predictions that run at the same time; `render.yaml` sets `2` |
| `RUFACT_PREDICTION_QUEUE_TIMEOUT_MS` | `500` | Wait for a free slot before `503` |
| `RUFACT_UVICORN_LIMIT_CONCURRENCY`, `RUFACT_UVICORN_BACKLOG` | `16`, `64` | Connection limits, Docker image only |
| `PORT` | `8000` | Port, Docker image only |
| `RUFACT_RU_MODEL_PATH` or `RUFACT_MODEL_PATH`; `RUFACT_EN_MODEL_PATH` | `ml/artifacts/...` | Other model files. The Docker image sets the last two |
| `RUFACT_RU_MODEL_SHA256` or `RUFACT_MODEL_SHA256`; `RUFACT_EN_MODEL_SHA256` | none | Optional second check; must equal the manifest |
| `RUFACT_UZ_MODEL_PATH` | none | Optional Uzbek style model. Loading it runs code from the file, so name only a file you built |

`.env.example` holds the same settings, except `PORT`.

## Hosting

`render.yaml` describes a Docker service on Render: free plan, Frankfurt, health check `/health`, deployment after the
GitHub checks pass. Deployment steps are in [docs/OPERATIONS.md](../docs/OPERATIONS.md).

- The image runs as an unprivileged user, without development packages and without a server banner.
- Run one process and one replica. Used tokens are remembered in the memory of one process, so two processes would
  each accept the same token once.
- The free server sleeps after 15 idle minutes and then needs about a minute to wake. The web application waits
  8 seconds for `/predict` and 2.5 seconds for `/uz-check`, so a sleeping server means no wording rating.
- The free server has 512 MB of memory. The service used 232 MB in a local measurement on 2026-12-20, with or without
  the Uzbek style model. The limits of the hosting plan were not rechecked on the provider's page.
- The Docker health check calls `127.0.0.1`. If that name is missing in `RUFACT_ALLOWED_HOSTS`, Docker reports the
  container as unhealthy.
- In production `ML_API_URL` must use HTTPS. The web application ignores any other address, except on the same computer.

## Known limitations

- The models learned wording, topics and sources, not truth. Quality, data rights and forbidden uses are in
  [MODEL_CARD.md](MODEL_CARD.md).
- The web application and this service detect the language separately and may disagree. The text then gets `422` and no
  wording rating. How often this happens is not measured yet.
