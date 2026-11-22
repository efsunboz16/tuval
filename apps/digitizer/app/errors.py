"""The project's error shape: {"error": {"code", "message", "details"}}.

Codes and statuses mirror packages/shared/src/errors.ts.
"""

from __future__ import annotations

from typing import Any

from fastapi.responses import JSONResponse

# The codes this service returns, with the status errors.ts gives them.
ERROR_STATUS = {
    "VALIDATION_ERROR": 400,
    "UNAUTHENTICATED": 401,
    "DIGITIZE_FRAME_INVALID": 422,
    "RATE_LIMITED": 429,
    "INTERNAL_ERROR": 500,
    "DIGITIZE_FRAME_UNAVAILABLE": 502,
    "DIGITIZE_OUTPUT_FAILED": 502,
}


class ServiceError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ):
        super().__init__(message)
        if code not in ERROR_STATUS:
            raise ValueError(f"unknown error code {code}")
        self.code = code
        self.message = message
        self.details = details or {}
        self.headers = headers

    @property
    def status(self) -> int:
        return ERROR_STATUS[self.code]


def error_response(error: ServiceError) -> JSONResponse:
    body = {"error": {"code": error.code, "message": error.message, "details": error.details}}
    return JSONResponse(body, status_code=error.status, headers=error.headers)
