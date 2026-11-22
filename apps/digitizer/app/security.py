"""Request signing: X-Signature = hex(HMAC-SHA256(raw body, DIGITIZER_SECRET))."""

from __future__ import annotations

import hashlib
import hmac
from datetime import UTC, datetime

from app.errors import ServiceError

SIGNATURE_HEADER = "X-Signature"


def sign(body: bytes, secret: bytes) -> str:
    return hmac.new(secret, body, hashlib.sha256).hexdigest()


def verify_signature(body: bytes, signature: str | None, secret: bytes) -> None:
    """Checked over the raw bytes, before any parsing; constant time."""
    if not signature:
        raise ServiceError("UNAUTHENTICATED", f"missing {SIGNATURE_HEADER} header")
    expected = sign(body, secret)
    if not hmac.compare_digest(expected, signature.strip().lower()):
        raise ServiceError("UNAUTHENTICATED", "signature does not match the body")


def check_fresh(
    issued_at: datetime, max_age_s: int, max_skew_s: int, now: datetime | None = None
) -> None:
    """A signed request is good for a few minutes only, so a captured one cannot be replayed."""
    now = now or datetime.now(UTC)
    age = (now - issued_at).total_seconds()
    if age > max_age_s:
        raise ServiceError("UNAUTHENTICATED", "request has expired", {"ageS": round(age)})
    if age < -max_skew_s:
        raise ServiceError("UNAUTHENTICATED", "request is dated in the future")
