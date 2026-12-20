from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from typing import Any

from fastapi import HTTPException, Request, status

JWT_ISSUER = "rufact-web"
JWT_AUDIENCE = "rufact-ml"
JWT_SUBJECT = "/predict"
UZBEK_CHECK_SUBJECT = "/uz-check"
MAX_TOKEN_LIFETIME_SECONDS = 60
CLOCK_SKEW_SECONDS = 5
MIN_SECRET_BYTES = 32
MAX_BODY_BYTES = 24_000


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid service authorization.",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _decode_segment(segment: str) -> Any:
    padding = "=" * (-len(segment) % 4)
    return json.loads(base64.urlsafe_b64decode(segment + padding))


async def _require_token(request: Request, subject: str) -> None:
    secret = os.getenv("ML_API_JWT_SECRET", "").strip()
    if len(secret.encode("utf-8")) < MIN_SECRET_BYTES:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Service authentication is not configured.",
        )

    authorization = request.headers.get("authorization", "")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise _unauthorized()

    parts = token.split(".")
    if len(parts) != 3:
        raise _unauthorized()
    encoded_header, encoded_payload, encoded_signature = parts

    expected_signature = base64.urlsafe_b64encode(
        hmac.new(
            secret.encode("utf-8"),
            f"{encoded_header}.{encoded_payload}".encode(),
            hashlib.sha256,
        ).digest()
    ).rstrip(b"=").decode()
    # Bytes: compare_digest raises on non-ASCII text, and a header can carry any byte.
    if not hmac.compare_digest(expected_signature.encode(), encoded_signature.encode()):
        raise _unauthorized()

    try:
        header = _decode_segment(encoded_header)
        claims = _decode_segment(encoded_payload)
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
        raise _unauthorized() from None

    if not isinstance(header, dict) or header != {"alg": "HS256", "typ": "JWT"}:
        raise _unauthorized()
    if not isinstance(claims, dict):
        raise _unauthorized()

    issued_at = claims.get("iat")
    expires_at = claims.get("exp")
    request_id = claims.get("jti")
    now = int(time.time())
    valid_times = (
        type(issued_at) is int
        and type(expires_at) is int
        and issued_at <= now + CLOCK_SKEW_SECONDS
        and expires_at > now - CLOCK_SKEW_SECONDS
        and 0 < expires_at - issued_at <= MAX_TOKEN_LIFETIME_SECONDS
    )
    valid_identity = (
        claims.get("iss") == JWT_ISSUER
        and claims.get("aud") == JWT_AUDIENCE
        and claims.get("sub") == subject
        and isinstance(request_id, str)
        and 0 < len(request_id) <= 128
        and hmac.compare_digest(
            request.headers.get("x-request-id", "").encode(), request_id.encode()
        )
    )
    if not valid_times or not valid_identity:
        raise _unauthorized()

    raw_body = await request.body()
    if len(raw_body) > MAX_BODY_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Request body is too large.",
        )
    expected_digest = hashlib.sha256(raw_body).hexdigest()
    body_digest = claims.get("bodySha256")
    if not isinstance(body_digest, str) or not hmac.compare_digest(
        expected_digest.encode(), body_digest.encode()
    ):
        raise _unauthorized()

    replay_cache: dict[str, int] = request.app.state.jwt_replay_cache
    async with request.app.state.jwt_replay_lock:
        expired = [key for key, expiry in replay_cache.items() if expiry <= now]
        for key in expired:
            replay_cache.pop(key, None)
        if request_id in replay_cache:
            raise _unauthorized()
        replay_cache[request_id] = expires_at + CLOCK_SKEW_SECONDS


async def require_service_jwt(request: Request) -> None:
    await _require_token(request, JWT_SUBJECT)


async def require_uzbek_check_jwt(request: Request) -> None:
    """A token signed for /predict does not open /uz-check, and the other way round."""
    await _require_token(request, UZBEK_CHECK_SUBJECT)
