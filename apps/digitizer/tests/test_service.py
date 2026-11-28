import hashlib
import json
import threading
from datetime import UTC, datetime, timedelta

import httpx2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.security import sign
from pipeline import PIPELINE_VERSION
from tests.images import decode_jpeg, jpeg_bytes

SECRET = b"k" * 32
STORAGE = "http://localhost:9000"
FRAME_URL = f"{STORAGE}/tuval-private/raw/1.jpg?X-Amz-Signature=get"
PUT_URL = f"{STORAGE}/tuval-private/digitized/1.jpg?X-Amz-Signature=put"


class FakeStorage:
    """Stands in for RustFS/R2 behind presigned URLs."""

    def __init__(self):
        self.objects: dict[str, bytes] = {}
        self.put_types: dict[str, str] = {}
        self.fail_put = False
        self.requests: list[str] = []

    def handler(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(f"{request.method} {request.url}")
        key = request.url.path
        if request.method == "GET":
            if key not in self.objects:
                return httpx2.Response(403, text="AccessDenied")
            return httpx2.Response(200, content=self.objects[key])
        if request.method == "PUT":
            if self.fail_put:
                return httpx2.Response(403, text="SignatureDoesNotMatch")
            self.objects[key] = request.read()
            self.put_types[key] = request.headers["content-type"]
            return httpx2.Response(200)
        return httpx2.Response(405)


@pytest.fixture
def storage(pattern):
    fake = FakeStorage()
    photo = np.full((500, 700, 3), 90, np.uint8)
    photo[100:400, 150:550] = pattern
    fake.objects["/tuval-private/raw/1.jpg"] = jpeg_bytes(photo)
    return fake


def settings(**overrides) -> Settings:
    return Settings(secret=SECRET, storage_hosts=frozenset({"localhost:9000"}), **overrides)


@pytest.fixture
def client(storage):
    app = create_app(settings(), httpx2.MockTransport(storage.handler))
    with TestClient(app) as test_client:
        yield test_client


def job(**overrides) -> dict:
    body = {
        "artworkId": "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
        "issuedAt": datetime.now(UTC).isoformat(),
        "frames": [FRAME_URL],
        "hints": {
            "corners": [[150, 100], [550, 100], [550, 400], [150, 400]],
            "physicalSize": None,
            "surface": "paper",
            "calibrationCard": False,
        },
        "output": {"putUrl": PUT_URL, "maxLongEdge": 4096},
    }
    body.update(overrides)
    return body


def post(client: TestClient, body: dict | bytes, signature: str | None = "auto"):
    raw = body if isinstance(body, bytes) else json.dumps(body).encode()
    headers = {"Content-Type": "application/json"}
    if signature == "auto":
        headers["X-Signature"] = sign(raw, SECRET)
    elif signature is not None:
        headers["X-Signature"] = signature
    return client.post("/v1/digitize", content=raw, headers=headers)


def error_code(response) -> str:
    body = response.json()
    assert set(body["error"]) == {"code", "message", "details"}
    return body["error"]["code"]


def test_health(client):
    assert client.get("/health").json() == {"status": "ok", "pipelineVersion": PIPELINE_VERSION}


def test_no_docs_pages(client):
    assert client.get("/docs").status_code == 404
    assert client.get("/openapi.json").status_code == 404


def test_digitize_round_trip(client, storage, pattern):
    response = post(client, job())
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["aspectSource"] == "quad"
    assert body["calibrationCard"] is None
    assert (body["width"], body["height"]) == (400, 300)
    assert body["corners"] == [[150, 100], [550, 100], [550, 400], [150, 400]]
    assert body["pipelineVersion"] == PIPELINE_VERSION
    assert body["cornerConfidence"] == 1.0
    assert body["alternateCorners"] is None  # the person's corners: nothing to offer
    stored = storage.objects["/tuval-private/digitized/1.jpg"]
    assert body["bytes"] == len(stored)
    assert body["sha256"] == hashlib.sha256(stored).hexdigest()
    quality = body["quality"]
    assert 0 <= quality["score"] <= 100 and quality["verdict"] in {"good", "retake"}
    # A 400 × 300 work is small: the score says so, with a code the app can word.
    assert [issue["code"] for issue in quality["issues"]] == ["LOW_RESOLUTION"]
    assert {"S0", "S1", "S2", "S3", "S4", "S6", "S7", "S8"} == set(body["timingsMs"])
    out = decode_jpeg(storage.objects["/tuval-private/digitized/1.jpg"])
    assert out.shape == (300, 400, 3)
    assert np.abs(out.astype(int) - pattern.astype(int)).mean() < 8
    assert storage.put_types["/tuval-private/digitized/1.jpg"] == "image/jpeg"


def test_digitize_uses_the_typed_size(client):
    corners = [[150, 100], [550, 100], [550, 400], [150, 400]]
    hints = {"corners": corners, "physicalSize": {"h": 50, "w": 60}}
    body = post(client, job(hints=hints)).json()
    assert body["aspectSource"] == "user"
    assert (body["width"], body["height"]) == (400, 333)


def test_digitize_takes_the_phones_suggestion(client):
    # The camera's live corners, a little off: weighed and refined, not taken as given.
    suggested = [[156, 104], [546, 97], [553, 404], [146, 396]]
    body = post(client, job(hints={"suggestedCorners": suggested})).json()
    assert body["params"]["S1"]["source"] == "detected"
    assert body["params"]["S1"]["suggested"] is True
    truth = np.array([[150, 100], [550, 100], [550, 400], [150, 400]], dtype=float)
    assert np.abs(np.array(body["corners"]) - truth).max() < 4


def test_digitize_ignores_a_typed_size_far_from_the_photo(client):
    corners = [[150, 100], [550, 100], [550, 400], [150, 400]]
    hints = {"corners": corners, "physicalSize": {"h": 50, "w": 100}}
    body = post(client, job(hints=hints)).json()
    assert body["aspectSource"] != "user"
    assert (body["width"], body["height"]) == (400, 300)
    assert body["params"]["S2"]["sizeIgnored"] == 2.0


def test_digitize_finds_the_corners_itself(client):
    body = post(client, job(hints={"corners": None})).json()
    corners = np.array(body["corners"])
    assert np.abs(corners - [[150, 100], [550, 100], [550, 400], [150, 400]]).max() < 3
    assert body["params"]["S1"]["source"] == "detected"
    assert body["cornerConfidence"] > 0.5


def test_digitize_fetches_every_frame_of_a_burst(client, storage):
    # The same photo three times: nothing to take from the others, but all are fetched.
    urls = [FRAME_URL] + [FRAME_URL.replace("1.jpg", f"1-{n}.jpg") for n in (1, 2)]
    for n in (1, 2):
        storage.objects[f"/tuval-private/raw/1-{n}.jpg"] = storage.objects[
            "/tuval-private/raw/1.jpg"
        ]
    body = post(client, job(frames=urls)).json()
    fetched = [r for r in storage.requests if r.startswith("GET")]
    assert len(fetched) == 3
    assert "S5" in body["timingsMs"]
    assert body["params"]["S5"]["frames"] == 3


def test_digitize_without_enhancement(client, storage, pattern):
    body = post(
        client,
        job(hints={"corners": [[150, 100], [550, 100], [550, 400], [150, 400]], "enhance": False}),
    ).json()
    assert body["params"]["enhance"] is False
    assert "S3" not in body["timingsMs"]


@pytest.mark.parametrize("signature", [None, "", "00" * 32, "not-hex"])
def test_refuses_a_missing_or_wrong_signature(client, storage, signature):
    response = post(client, job(), signature=signature)
    assert response.status_code == 401
    assert error_code(response) == "UNAUTHENTICATED"
    assert storage.requests == []


def test_refuses_a_body_changed_after_signing(client, storage):
    raw = json.dumps(job()).encode()
    signature = sign(raw, SECRET)
    tampered = raw.replace(b"raw/1.jpg", b"raw/2.jpg")
    assert post(client, tampered, signature=signature).status_code == 401
    assert storage.requests == []


def test_refuses_a_signature_made_with_another_secret(client):
    raw = json.dumps(job()).encode()
    assert post(client, raw, signature=sign(raw, b"x" * 32)).status_code == 401


def test_signature_is_case_insensitive_hex(client):
    raw = json.dumps(job()).encode()
    assert post(client, raw, signature=sign(raw, SECRET).upper()).status_code == 200


# Offsets, not times: a time taken when the tests are collected is a minute or more
# older by the time a long run reaches this test.
@pytest.mark.parametrize("offset", [timedelta(minutes=-6), timedelta(minutes=2)])
def test_refuses_old_or_future_requests(client, storage, offset):
    response = post(client, job(issuedAt=(datetime.now(UTC) + offset).isoformat()))
    assert response.status_code == 401
    assert error_code(response) == "UNAUTHENTICATED"
    assert storage.requests == []


@pytest.mark.parametrize(
    "overrides",
    [
        {"issuedAt": "2026-11-23T10:00:00"},  # no time zone
        {"frames": []},
        {"frames": [FRAME_URL] * 4},
        {"hints": {"corners": [[0, 0], [1, 1], [2, 2]]}},
        {"hints": {"suggestedCorners": [[0, 0], [1, 1]]}},
        {"hints": {"surface": "wood"}},
        {"hints": {"physicalSize": {"h": 0, "w": 30}}},
        {"output": {"putUrl": PUT_URL, "maxLongEdge": 10000}},
        {"unknown": True},
        {"artworkId": ""},
    ],
)
def test_refuses_invalid_requests(client, overrides):
    response = post(client, job(**overrides))
    assert response.status_code == 400
    assert error_code(response) == "VALIDATION_ERROR"
    assert response.json()["error"]["details"]["issues"]


def test_refuses_malformed_json(client):
    response = post(client, b"{not json")
    assert response.status_code == 400
    assert error_code(response) == "VALIDATION_ERROR"


def test_refuses_an_oversized_body(client):
    response = post(client, job(artworkId="x" * 64, padding="p" * 70_000))
    assert response.status_code == 400
    assert error_code(response) == "VALIDATION_ERROR"


@pytest.mark.parametrize(
    "url",
    [
        "http://169.254.169.254/latest/meta-data/",
        "http://localhost:4000/api/admin",
        "http://localhost:9000.evil.example/x",
        "file:///etc/passwd",
        "http://user:pw@localhost:9000/tuval-private/raw/1.jpg",
    ],
)
def test_only_talks_to_the_storage(client, storage, url):
    for body in (job(frames=[url]), job(output={"putUrl": url})):
        response = post(client, body)
        assert response.status_code == 400
        assert error_code(response) == "VALIDATION_ERROR"
    assert storage.requests == []


def test_does_not_follow_redirects(storage):
    def handler(request: httpx2.Request) -> httpx2.Response:
        return httpx2.Response(302, headers={"Location": "http://169.254.169.254/"})

    app = create_app(settings(), httpx2.MockTransport(handler))
    with TestClient(app) as test_client:
        response = post(test_client, job())
    assert response.status_code == 502
    assert error_code(response) == "DIGITIZE_FRAME_UNAVAILABLE"


def test_reports_a_missing_frame(client, storage):
    storage.objects.clear()
    response = post(client, job())
    assert response.status_code == 502
    assert error_code(response) == "DIGITIZE_FRAME_UNAVAILABLE"
    assert response.json()["error"]["details"] == {"frame": 0, "status": 403}


def test_refuses_a_frame_that_is_not_an_image(client, storage):
    storage.objects["/tuval-private/raw/1.jpg"] = b"<html>nope</html>"
    response = post(client, job())
    assert response.status_code == 422
    assert error_code(response) == "DIGITIZE_FRAME_INVALID"


def test_refuses_a_frame_over_the_size_limit(storage):
    app = create_app(settings(max_frame_bytes=1000), httpx2.MockTransport(storage.handler))
    with TestClient(app) as test_client:
        response = post(test_client, job())
    assert response.status_code == 422
    assert error_code(response) == "DIGITIZE_FRAME_INVALID"


def test_refuses_corners_outside_the_photo(client, storage):
    hints = {"corners": [[150, 100], [5000, 100], [550, 400], [150, 400]]}
    response = post(client, job(hints=hints))
    assert response.status_code == 400
    assert error_code(response) == "VALIDATION_ERROR"
    assert "/tuval-private/digitized/1.jpg" not in storage.objects


def test_reports_a_failed_upload(client, storage):
    storage.fail_put = True
    response = post(client, job())
    assert response.status_code == 502
    assert error_code(response) == "DIGITIZE_OUTPUT_FAILED"


def test_busy_service_asks_to_retry(storage):
    entered, release = threading.Event(), threading.Event()

    def slow(request: httpx2.Request) -> httpx2.Response:
        if request.method == "GET":
            entered.set()
            release.wait(5)
        return storage.handler(request)

    app = create_app(settings(concurrency=1), httpx2.MockTransport(slow))
    with TestClient(app) as test_client:
        first: list = []
        worker = threading.Thread(target=lambda: first.append(post(test_client, job())))
        worker.start()
        assert entered.wait(5)
        second = post(test_client, job())
        release.set()
        worker.join(10)
    assert second.status_code == 429
    assert second.headers["retry-after"] == "5"
    assert error_code(second) == "RATE_LIMITED"
    assert first[0].status_code == 200


def test_unexpected_errors_keep_the_error_shape(storage, monkeypatch):
    import app.main as main

    def boom(*args, **kwargs):
        raise RuntimeError("secret internals")

    monkeypatch.setattr(main, "digitize", boom)
    app = create_app(settings(), httpx2.MockTransport(storage.handler))
    with TestClient(app, raise_server_exceptions=False) as test_client:
        response = post(test_client, job())
    assert response.status_code == 500
    assert error_code(response) == "INTERNAL_ERROR"
    assert "secret internals" not in response.text


def test_signature_matches_the_api_vector():
    # The same vector is in apps/api/src/lib/digitizer.test.ts: both sides must agree.
    body = b'{"artworkId":"a","issuedAt":"2026-11-23T10:00:00Z"}'
    assert sign(body, b"s" * 32) == (
        "4bca44678eb67fe313c9ba3d004e517a9387c028e7721cb73f96359a62e05caf"
    )
