"""Settings, read from the environment once at start-up."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass
from urllib.parse import urlsplit

MIN_SECRET_LENGTH = 32


class ConfigError(RuntimeError):
    """The service refuses to start: a setting is missing or unsafe."""


@dataclass(frozen=True)
class Settings:
    secret: bytes
    # host:port pairs the service may fetch from and upload to: the object storage only.
    storage_hosts: frozenset[str]
    # Requests older than this (or this far in the future) are refused: no replays.
    max_request_age_s: int = 300
    max_clock_skew_s: int = 60
    max_body_bytes: int = 64 * 1024
    max_frame_bytes: int = 40 * 1024 * 1024
    http_timeout_s: float = 30.0
    concurrency: int = 1


def host_key(url: str) -> str | None:
    """'host:port' of an http(s) URL, lower case, default port filled in; None otherwise."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.hostname:
        return None
    if parts.username is not None or parts.password is not None:
        return None
    port = port or (443 if parts.scheme == "https" else 80)
    return f"{parts.hostname.lower()}:{port}"


def parse_hosts(text: str) -> frozenset[str]:
    """'localhost:9000, x.r2.cloudflarestorage.com' → {'localhost:9000', 'x…:443'}."""
    hosts = set()
    for item in text.split(","):
        item = item.strip()
        if not item:
            continue
        url = item if "://" in item else ("http://" if ":" in item else "https://") + item
        key = host_key(url)
        if key is None:
            raise ConfigError(f"DIGITIZER_STORAGE_HOSTS: {item!r} is not a host")
        hosts.add(key)
    return frozenset(hosts)


def load_settings(env: Mapping[str, str] = os.environ) -> Settings:
    secret = env.get("DIGITIZER_SECRET", "")
    if len(secret) < MIN_SECRET_LENGTH:
        raise ConfigError(
            f"DIGITIZER_SECRET must be at least {MIN_SECRET_LENGTH} characters "
            "(e.g. `openssl rand -hex 32`)"
        )
    hosts = parse_hosts(env.get("DIGITIZER_STORAGE_HOSTS", ""))
    if not hosts:
        raise ConfigError("DIGITIZER_STORAGE_HOSTS is empty: name the object storage host")
    concurrency = int(env.get("DIGITIZER_CONCURRENCY", "1"))
    if concurrency < 1:
        raise ConfigError("DIGITIZER_CONCURRENCY must be at least 1")
    return Settings(secret=secret.encode(), storage_hosts=hosts, concurrency=concurrency)
