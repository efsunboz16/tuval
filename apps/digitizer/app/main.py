"""FastAPI app: GET /health and POST /v1/digitize (docs/DIGITIZATION.md §5).

uv run uvicorn app.main:create_app --factory --port 8000
"""

from __future__ import annotations

import hashlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import anyio
import httpx2
import numpy as np
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.config import Settings, load_settings
from app.errors import ServiceError, error_response
from app.schemas import DigitizeRequest, DigitizeResponse, Quality
from app.security import SIGNATURE_HEADER, check_fresh, verify_signature
from app.storage import check_url, fetch_frame, put_output
from pipeline import PIPELINE_VERSION, FrameInvalidError, Hints, QuadInvalidError, digitize

log = logging.getLogger("digitizer")


def create_app(
    settings: Settings | None = None, transport: httpx2.BaseTransport | None = None
) -> FastAPI:
    settings = settings or load_settings()
    client = httpx2.Client(
        transport=transport, follow_redirects=False, timeout=settings.http_timeout_s
    )
    limiter = anyio.CapacityLimiter(settings.concurrency)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        client.close()

    # No docs pages: the only caller is the API, and the contract lives in DIGITIZATION.md.
    app = FastAPI(
        title="Tuval digitizer",
        version=PIPELINE_VERSION,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )

    @app.exception_handler(ServiceError)
    async def on_service_error(_: Request, error: ServiceError) -> JSONResponse:
        return error_response(error)

    @app.exception_handler(RequestValidationError)
    async def on_validation_error(_: Request, error: RequestValidationError) -> JSONResponse:
        return error_response(ServiceError("VALIDATION_ERROR", "invalid request"))

    @app.exception_handler(Exception)
    async def on_unexpected(_: Request, error: Exception) -> JSONResponse:
        log.exception("unexpected error", exc_info=error)
        return error_response(ServiceError("INTERNAL_ERROR", "digitization failed"))

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok", "pipelineVersion": PIPELINE_VERSION}

    @app.post("/v1/digitize")
    async def digitize_route(request: Request) -> JSONResponse:
        body = await read_body(request, settings.max_body_bytes)
        verify_signature(body, request.headers.get(SIGNATURE_HEADER), settings.secret)
        try:
            job = DigitizeRequest.model_validate_json(body)
        except ValidationError as error:
            details = {"issues": issues(error)}
            raise ServiceError("VALIDATION_ERROR", "invalid request", details) from None
        check_fresh(job.issued_at, settings.max_request_age_s, settings.max_clock_skew_s)
        for index, url in enumerate(job.frames):
            check_url(url, settings, f"frames[{index}]")
        check_url(job.output.put_url, settings, "output.putUrl")

        try:
            limiter.acquire_nowait()
        except anyio.WouldBlock:
            # The job queue retries; better than holding the API's request open.
            raise ServiceError("RATE_LIMITED", "busy", headers={"Retry-After": "5"}) from None
        try:
            response = await anyio.to_thread.run_sync(run, job, settings, client)
        finally:
            limiter.release()
        return JSONResponse(response.model_dump(mode="json", by_alias=True))

    return app


async def read_body(request: Request, limit: int) -> bytes:
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > limit:
        raise ServiceError("VALIDATION_ERROR", f"body is over {limit} bytes")
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > limit:
            raise ServiceError("VALIDATION_ERROR", f"body is over {limit} bytes")
    return bytes(body)


def issues(error: ValidationError) -> list[dict[str, str]]:
    return [
        {"path": ".".join(str(p) for p in e["loc"]), "message": e["msg"]} for e in error.errors()
    ]


def run(job: DigitizeRequest, settings: Settings, client: httpx2.Client) -> DigitizeResponse:
    """The blocking part, on a worker thread: fetch, process, upload."""
    # The photo and, for a burst, its other frames (S5, ROADMAP 9.6b).
    frames = [fetch_frame(client, url, settings, i) for i, url in enumerate(job.frames)]
    hints = job.hints
    try:
        result = digitize(
            frames,
            Hints(
                corners=np.array(hints.corners) if hints.corners is not None else None,
                suggested_corners=np.array(hints.suggested_corners)
                if hints.suggested_corners is not None
                else None,
                physical_size=(hints.physical_size.h, hints.physical_size.w)
                if hints.physical_size is not None
                else None,
                surface=hints.surface,
                calibration_card=hints.calibration_card,
                enhance=hints.enhance,
            ),
            job.output.max_long_edge,
        )
    except FrameInvalidError as error:
        raise ServiceError("DIGITIZE_FRAME_INVALID", str(error), {"frame": 0}) from error
    except QuadInvalidError as error:
        raise ServiceError(
            "VALIDATION_ERROR", str(error), {"issues": [{"path": "hints.corners"}]}
        ) from error
    put_output(client, job.output.put_url, result.jpeg)
    log.info("digitized %s in %s", job.artwork_id, result.timings_ms)
    return DigitizeResponse(
        corners=result.corners.tolist(),
        corner_confidence=result.corner_confidence,
        alternate_corners=None
        if result.alternate_corners is None
        else result.alternate_corners.tolist(),
        aspect_source=result.aspect_source,
        calibration_card=result.calibration_card,
        width=result.width,
        height=result.height,
        bytes=len(result.jpeg),
        sha256=hashlib.sha256(result.jpeg).hexdigest(),
        params=result.params,
        quality=Quality(
            score=result.quality["score"],
            verdict=result.quality["verdict"],
            issues=result.quality["issues"],
        ),
        timings_ms=result.timings_ms,
        pipeline_version=PIPELINE_VERSION,
    )
