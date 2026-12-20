import asyncio
import base64
import hashlib
import hmac
import json
import time
import uuid

import joblib
import pytest
import sklearn
from fastapi.testclient import TestClient
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline

from rufact_ml.main import BodyLimit, app
from rufact_ml.uzbek_check import load_style_model

TEST_JWT_SECRET = "test-only-service-secret-with-at-least-32-bytes"


@pytest.fixture(autouse=True)
def service_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ML_API_JWT_SECRET", TEST_JWT_SECRET)


def _encode_json(value: dict[str, object]) -> str:
    raw = json.dumps(value, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _authorized_request(
    payload: dict[str, str], secret: str = TEST_JWT_SECRET, subject: str = "/predict"
):
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    now = int(time.time())
    request_id = str(uuid.uuid4())
    header = _encode_json({"alg": "HS256", "typ": "JWT"})
    claims = _encode_json(
        {
            "iss": "rufact-web",
            "aud": "rufact-ml",
            "sub": subject,
            "iat": now,
            "exp": now + 30,
            "jti": request_id,
            "bodySha256": hashlib.sha256(body).hexdigest(),
        }
    )
    unsigned = f"{header}.{claims}"
    signature = (
        base64.urlsafe_b64encode(
            hmac.new(secret.encode(), unsigned.encode(), hashlib.sha256).digest()
        )
        .rstrip(b"=")
        .decode()
    )
    return body, {
        "Authorization": f"Bearer {unsigned}.{signature}",
        "Content-Type": "application/json",
        "X-Request-ID": request_id,
    }


def _post_prediction(client: TestClient, text: str):
    body, headers = _authorized_request({"text": text})
    return client.post("/predict", content=body, headers=headers)


def test_health_and_prediction_contract() -> None:
    analyzed_text = (
        "Срочно перешлите всем: неизвестные эксперты доказали, что этот "
        "метод гарантированно помогает каждому без исключения."
    )
    with TestClient(app) as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["ready"] is True

        response = _post_prediction(client, analyzed_text)
        assert response.status_code == 200
        payload = response.json()
        assert payload["label"] in {"REAL", "FAKE"}
        assert 0.5 <= payload["confidence"] <= 1
        assert payload["meta"] == {
            "engine": "external-model",
            "engineVersion": "tfidf-word-char-logreg-ru-v2",
            "externalSourcesChecked": False,
            "language": "ru",
        }
        for evidence in payload["evidence"]:
            assert evidence["start"] < evidence["end"]
            assert analyzed_text[evidence["start"] : evidence["end"]] == evidence["quote"]


def test_prediction_validation() -> None:
    with TestClient(app) as client:
        assert _post_prediction(client, "   ").status_code == 422
        assert _post_prediction(client, "а" * 5001).status_code == 422


def test_prediction_requires_valid_body_bound_jwt() -> None:
    with TestClient(app) as client:
        assert client.post("/predict", json={"text": "Тест"}).status_code == 401

        body, headers = _authorized_request({"text": "Исходный текст"})
        tampered = json.dumps(
            {"text": "Изменённый текст"}, ensure_ascii=False, separators=(",", ":")
        ).encode()
        assert body != tampered
        assert client.post("/predict", content=tampered, headers=headers).status_code == 401


def test_prediction_rejects_replayed_jwt() -> None:
    with TestClient(app) as client:
        body, headers = _authorized_request({"text": "Проверяем повтор токена"})
        assert client.post("/predict", content=body, headers=headers).status_code == 200
        assert client.post("/predict", content=body, headers=headers).status_code == 401


def test_prediction_rejects_when_capacity_is_exhausted() -> None:
    with TestClient(app) as client:
        client.app.state.predict_semaphore = asyncio.Semaphore(0)
        client.app.state.prediction_queue_timeout_seconds = 0.01
        response = _post_prediction(client, "Проверяем перегрузку сервиса")
        assert response.status_code == 503
        assert response.headers["retry-after"] == "1"


def test_prediction_rejects_oversized_declared_body() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/predict",
            content=b"{}",
            headers={"Content-Length": "24001"},
        )
        assert response.status_code == 413


def test_model_info_exposes_measured_quality() -> None:
    with TestClient(app) as client:
        response = client.get("/model-info")
        assert response.status_code == 200
        payload = response.json()
        headline = payload["evaluation"]["externalNestedCrossValidation"]
        assert headline["samples"] == 157
        assert headline["metrics"]["accuracy"] == 0.808917
        assert headline["metrics"]["confusionMatrix"] == [[65, 11], [19, 62]]


def test_english_routing_and_quality() -> None:
    with TestClient(app) as client:
        response = _post_prediction(client, "Trump has six wives")
        assert response.status_code == 200
        payload = response.json()
        assert payload["meta"]["language"] == "en"
        assert payload["meta"]["engineVersion"] == "tfidf-word-char-logreg-en-v2"
        assert "English" in payload["explanation"]
        assert client.get("/health").json()["availableModels"].keys() == {"ru", "en"}
        info = client.get("/model-info?language=en")
        assert info.status_code == 200
        assert info.json()["language"] == "en"
        test_metrics = info.json()["evaluation"]["heldOutTest"]
        assert test_metrics["samples"] == 1016
        assert test_metrics["metrics"]["accuracy"] == 0.650591
        for evidence in payload["evidence"]:
            assert "Trump has six wives"[evidence["start"] : evidence["end"]] == evidence["quote"]


@pytest.mark.parametrize(
    "text",
    [
        "Bu xabar rost emas va uning manbasi yo‘q.",
        "Бу хабар рост эмас ва унинг манбаси йўқ.",
        "123456789",
        "中文测试",
    ],
)
def test_unsupported_text_never_falls_back_to_russian(text: str) -> None:
    with TestClient(app) as client:
        assert _post_prediction(client, text).status_code == 422


def test_explicit_language_mismatch_and_signed_body() -> None:
    with TestClient(app) as client:
        body, headers = _authorized_request({"text": "This is an English claim.", "language": "ru"})
        assert client.post("/predict", content=body, headers=headers).status_code == 422
        body, headers = _authorized_request({"text": "This is an English claim.", "language": "en"})
        assert client.post("/predict", content=body, headers=headers).status_code == 200
        body, headers = _authorized_request({"text": "This is an English claim.", "language": "uz"})
        assert client.post("/predict", content=body, headers=headers).status_code == 422
        assert client.get("/model-info?language=uz").status_code == 422


def _post_uzbek(client: TestClient, text: str, subject: str = "/uz-check"):
    body, headers = _authorized_request({"text": text}, subject=subject)
    return client.post("/uz-check", content=body, headers=headers)


def test_uzbek_check_warns_or_stays_silent_without_a_style_model(monkeypatch) -> None:
    monkeypatch.delenv("RUFACT_UZ_MODEL_PATH", raising=False)
    with TestClient(app) as client:
        scam = _post_uzbek(client, "Табриклаймиз, сиз машина ютдингиз! SMS кодни юборинг")
        assert scam.status_code == 200
        assert scam.json() == {
            "warns": True,
            "signs": ["asks_for_card_or_code", "says_you_won"],
            "modelSure": False,
            "modelLoaded": False,
        }
        plain = _post_uzbek(client, "Kutubxona yakshanba kuni ishlamaydi.")
        assert plain.json() == {
            "warns": False,
            "signs": [],
            "modelSure": False,
            "modelLoaded": False,
        }


def test_uzbek_check_needs_its_own_token() -> None:
    with TestClient(app) as client:
        assert client.post("/uz-check", json={"text": "Salom"}).status_code == 401
        assert _post_uzbek(client, "Salom", subject="/predict").status_code == 401
        english = {"text": "This is an English claim."}
        body, headers = _authorized_request(english, subject="/uz-check")
        assert client.post("/predict", content=body, headers=headers).status_code == 401
        assert _post_uzbek(client, " ").status_code == 422
        big = client.post("/uz-check", content=b"{}", headers={"Content-Length": "24001"})
        assert big.status_code == 413


def test_uzbek_check_uses_the_configured_style_model(monkeypatch, tmp_path) -> None:
    model = Pipeline([("features", TfidfVectorizer()), ("classifier", LogisticRegression(C=1000))])
    texts = ["sirli xabar tarqaldi bugun"] * 5 + ["majlis ertaga boladi zalda"] * 5
    model.fit(texts, [1] * 5 + [0] * 5)
    path = tmp_path / "uz.joblib"
    artifact = {"language": "uz", "base_model": model, "sklearn_version": sklearn.__version__}
    joblib.dump(artifact, path)
    monkeypatch.setenv("RUFACT_UZ_MODEL_PATH", str(path))

    with TestClient(app) as client:
        found = _post_uzbek(client, "Sirli xabar tarqaldi bugun").json()

    assert found == {"warns": True, "signs": [], "modelSure": True, "modelLoaded": True}


def test_a_file_that_is_not_the_uzbek_model_is_refused(tmp_path) -> None:
    path = tmp_path / "other.joblib"
    joblib.dump({"language": "ru", "base_model": None}, path)
    with pytest.raises(ValueError, match="not an Uzbek style model"):
        load_style_model(str(path))


@pytest.mark.parametrize("path", ["/predict", "/uz-check"])
def test_a_large_body_without_a_declared_length_is_refused_unread(path: str) -> None:
    with TestClient(app) as client:
        chunks = iter([b'{"text":"', b"a" * 30_000, b'"}'])
        response = client.post(path, content=chunks, headers={"Content-Type": "application/json"})
        assert "content-length" not in response.request.headers
        assert response.status_code == 413
        assert response.headers["x-content-type-options"] == "nosniff"


def test_a_signature_with_a_strange_byte_is_refused_not_crashed_on() -> None:
    with TestClient(app, raise_server_exceptions=False) as client:
        headers = {"Authorization": b"Bearer a.b.\xff", "X-Request-ID": "x"}
        response = client.post("/uz-check", json={"text": "Salom"}, headers=headers)
        assert response.status_code == 401


def test_the_body_limit_stops_reading_once_it_is_passed() -> None:
    read, sent = [], []

    async def receive():
        read.append(1)
        return {"type": "http.request", "body": b"x" * 10_000, "more_body": True}

    async def send(message):
        sent.append(message)

    async def never(*_):
        raise AssertionError("an oversized request must not reach the app")

    scope = {"type": "http", "method": "POST", "path": "/predict", "headers": []}
    asyncio.run(BodyLimit(never)(scope, receive, send))

    assert len(read) == 3
    assert sent[0]["status"] == 413
