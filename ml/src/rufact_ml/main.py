from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

from rufact_ml.auth import require_service_jwt, require_uzbek_check_jwt
from rufact_ml.model import ModelBundle, detect_language, load_model_bundle
from rufact_ml.schemas import (
    HealthResponse,
    ModelInfoResponse,
    PredictionRequest,
    PredictionResponse,
    RequestedLanguage,
    UzbekCheckRequest,
    UzbekCheckResponse,
)
from rufact_ml.uzbek_check import check_wording, load_style_model

load_dotenv(Path.cwd() / ".env.local", override=False)

MAX_BODY_BYTES = 24_000


def _positive_int(name: str, fallback: int) -> int:
    try:
        value = int(os.getenv(name, ""))
    except ValueError:
        return fallback
    return value if value > 0 else fallback


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.model = load_model_bundle()
    app.state.models = {"ru": app.state.model, "en": load_model_bundle(language="en")}
    app.state.uzbek_model = load_style_model(os.getenv("RUFACT_UZ_MODEL_PATH"))
    app.state.predict_semaphore = asyncio.Semaphore(
        _positive_int("RUFACT_MAX_CONCURRENT_PREDICTIONS", 4)
    )
    app.state.prediction_queue_timeout_seconds = (
        _positive_int("RUFACT_PREDICTION_QUEUE_TIMEOUT_MS", 500) / 1000
    )
    app.state.jwt_replay_cache = {}
    app.state.jwt_replay_lock = asyncio.Lock()
    yield
    app.state.model = None
    app.state.models = {}


is_production = os.getenv("RUFACT_ENV", "development").strip().lower() == "production"
docs_enabled = not is_production or os.getenv("RUFACT_API_DOCS_ENABLED", "").lower() == "true"

app = FastAPI(
    title="RuFact ML API",
    version="1.0.0",
    description=(
        "Russian and English text-style classification and Uzbek wording warnings. Results "
        "are probabilistic and do not constitute source-based fact-checking."
    ),
    lifespan=lifespan,
    docs_url="/docs" if docs_enabled else None,
    redoc_url="/redoc" if docs_enabled else None,
    openapi_url="/openapi.json" if docs_enabled else None,
)

allowed_hosts = [
    host.strip() for host in os.getenv("RUFACT_ALLOWED_HOSTS", "").split(",") if host.strip()
]
if allowed_hosts:
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)


class BodyLimit:
    """Count the body as it arrives and stop at the limit, whatever the headers say. FastAPI reads
    a whole body before it checks the token, and a chunked upload declares no length."""

    def __init__(self, app, limit: int = MAX_BODY_BYTES) -> None:
        self.app = app
        self.limit = limit

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        messages, size, more = [], 0, True
        while more:
            message = await receive()
            messages.append(message)
            size += len(message.get("body", b""))
            if size > self.limit:
                response = JSONResponse({"detail": "Request body is too large."}, status_code=413)
                await response(scope, receive, send)
                return
            more = message["type"] == "http.request" and message.get("more_body", False)

        async def replay():
            return messages.pop(0) if messages else await receive()

        await self.app(scope, replay, send)


# Added before the security headers below, so a refusal gets them too.
app.add_middleware(BodyLimit)


@app.middleware("http")
async def security_boundary(request: Request, call_next):
    declared_length = request.headers.get("content-length")
    if request.url.path in {"/predict", "/uz-check"} and declared_length:
        try:
            if int(declared_length) > MAX_BODY_BYTES:
                return JSONResponse(
                    {"detail": "Request body is too large."},
                    status_code=413,
                )
        except ValueError:
            return JSONResponse({"detail": "Invalid Content-Length."}, status_code=400)

    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


def _model(request: Request, language: str = "ru") -> ModelBundle:
    model = request.app.state.models.get(language)
    if not model:
        raise HTTPException(status_code=422, detail="No trained ML model for this language.")
    return model


@app.get("/health", response_model=HealthResponse, tags=["system"])
async def health(request: Request) -> HealthResponse:
    model = getattr(request.app.state, "model", None)
    models = getattr(request.app.state, "models", {})
    return HealthResponse(
        ready=set(models) == {"ru", "en"},
        modelVersion=model.version if model else None,
        availableModels={language: bundle.version for language, bundle in models.items()},
    )


@app.get("/model-info", response_model=ModelInfoResponse, tags=["model"])
async def model_info(request: Request, language: RequestedLanguage = "ru") -> ModelInfoResponse:
    return _model(request, language).info()


@app.post(
    "/predict",
    response_model=PredictionResponse,
    tags=["model"],
    dependencies=[Depends(require_service_jwt)],
)
async def predict(payload: PredictionRequest, request: Request) -> PredictionResponse:
    detected = detect_language(payload.text)
    language = detected if payload.language == "auto" else payload.language
    if language not in {"ru", "en"} or detected != language:
        raise HTTPException(
            status_code=422,
            detail="Text language is unsupported, ambiguous or does not match the selected model.",
        )
    model = _model(request, language)
    return await _with_capacity(request, model.predict, payload.text)


@app.post(
    "/uz-check",
    response_model=UzbekCheckResponse,
    tags=["model"],
    dependencies=[Depends(require_uzbek_check_jwt)],
)
async def uzbek_check(payload: UzbekCheckRequest, request: Request) -> UzbekCheckResponse:
    """For texts the web app has already identified as Uzbek; its detector decides that."""
    model = request.app.state.uzbek_model
    found = await _with_capacity(request, check_wording, payload.text, model)
    return UzbekCheckResponse(
        warns=found.warns,
        signs=list(found.signs),
        modelSure=found.model_is_sure,
        modelLoaded=model is not None,
    )


async def _with_capacity(request: Request, work, *args):
    """Run model work in the thread pool, within the shared concurrency limit."""
    semaphore = request.app.state.predict_semaphore
    try:
        await asyncio.wait_for(
            semaphore.acquire(),
            timeout=request.app.state.prediction_queue_timeout_seconds,
        )
    except TimeoutError as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Prediction capacity is temporarily exhausted.",
            headers={"Retry-After": "1"},
        ) from error

    try:
        return await run_in_threadpool(work, *args)
    finally:
        semaphore.release()
