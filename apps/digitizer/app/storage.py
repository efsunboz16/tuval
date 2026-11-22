"""Presigned GET/PUT against the object storage, and nothing else (no SSRF)."""

from __future__ import annotations

import httpx2

from app.config import Settings, host_key
from app.errors import ServiceError


def check_url(url: str, settings: Settings, field: str) -> None:
    key = host_key(url)
    if key is None or key not in settings.storage_hosts:
        raise ServiceError(
            "VALIDATION_ERROR", f"{field} must be a presigned URL of the object storage"
        )


def fetch_frame(client: httpx2.Client, url: str, settings: Settings, index: int) -> bytes:
    """Stream the frame in, refusing anything over the size limit."""
    limit = settings.max_frame_bytes
    try:
        with client.stream("GET", url) as response:
            if response.status_code != 200:
                raise ServiceError(
                    "DIGITIZE_FRAME_UNAVAILABLE",
                    f"frame {index} could not be fetched",
                    {"frame": index, "status": response.status_code},
                )
            declared = response.headers.get("content-length")
            if declared is not None and declared.isdigit() and int(declared) > limit:
                raise _too_large(index, limit)
            chunks, size = [], 0
            for chunk in response.iter_bytes():
                size += len(chunk)
                if size > limit:
                    raise _too_large(index, limit)
                chunks.append(chunk)
            return b"".join(chunks)
    except httpx2.HTTPError as error:
        raise ServiceError(
            "DIGITIZE_FRAME_UNAVAILABLE",
            f"frame {index} could not be fetched",
            {"frame": index, "reason": type(error).__name__},
        ) from error


def _too_large(index: int, limit: int) -> ServiceError:
    return ServiceError(
        "DIGITIZE_FRAME_INVALID", f"frame {index} is over {limit} bytes", {"frame": index}
    )


def put_output(client: httpx2.Client, url: str, jpeg: bytes) -> None:
    try:
        response = client.put(url, content=jpeg, headers={"Content-Type": "image/jpeg"})
    except httpx2.HTTPError as error:
        raise ServiceError(
            "DIGITIZE_OUTPUT_FAILED", "result could not be uploaded",
            {"reason": type(error).__name__},
        ) from error  # fmt: skip
    if not 200 <= response.status_code < 300:
        raise ServiceError(
            "DIGITIZE_OUTPUT_FAILED", "result could not be uploaded",
            {"status": response.status_code},
        )  # fmt: skip
