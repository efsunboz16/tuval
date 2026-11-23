"""Stage parameters live in params/<version>.json, so a change is a reviewed diff."""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

PARAMS_DIR = Path(__file__).parent / "params"
Params = dict[str, Any]


@cache
def _load(version: str) -> str:
    return (PARAMS_DIR / f"{version}.json").read_text(encoding="utf-8")


def load_params(version: str) -> Params:
    """A fresh copy each time, so callers may override values (eval sweeps do)."""
    return json.loads(_load(version))
