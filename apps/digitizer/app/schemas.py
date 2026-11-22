"""The /v1/digitize contract (docs/DIGITIZATION.md §5), camelCase on the wire."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

Point = Annotated[list[float], Field(min_length=2, max_length=2)]


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


class PhysicalSize(Model):
    h: float = Field(gt=0, le=10_000)
    w: float = Field(gt=0, le=10_000)


class DigitizeHints(Model):
    corners: Annotated[list[Point], Field(min_length=4, max_length=4)] | None = None
    physical_size: PhysicalSize | None = None
    surface: Literal["paper", "canvas", "glass"] = "paper"
    calibration_card: bool = False


class DigitizeOutput(Model):
    put_url: str = Field(max_length=4096)
    max_long_edge: int = Field(default=4096, ge=256, le=4096)


class DigitizeRequest(Model):
    artwork_id: str = Field(min_length=1, max_length=64)
    # When the API signed the request; old ones are refused (app/security.py).
    issued_at: AwareDatetime
    frames: Annotated[
        list[Annotated[str, Field(max_length=4096)]], Field(min_length=1, max_length=3)
    ]
    hints: DigitizeHints = Field(default_factory=DigitizeHints)
    output: DigitizeOutput


class QualityIssue(Model):
    code: str
    region: list[float] | None = None
    tip: str


class Quality(Model):
    # None until S8 (ROADMAP 9.3) scores the result.
    score: int | None = None
    issues: list[QualityIssue] = Field(default_factory=list)


class DigitizeResponse(Model):
    corners: list[Point]
    aspect_source: Literal["user", "camera", "quad"]
    width: int
    height: int
    params: dict
    quality: Quality
    timings_ms: dict[str, float]
    pipeline_version: str


__all__ = ["DigitizeRequest", "DigitizeResponse"]
