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
    # The camera's live detection (ROADMAP 9.6a): weighed against the pipeline's own.
    suggested_corners: Annotated[list[Point], Field(min_length=4, max_length=4)] | None = None
    physical_size: PhysicalSize | None = None
    surface: Literal["paper", "canvas", "glass"] = "paper"
    calibration_card: bool = False
    # The person's "automatic enhancement" switch: off keeps geometry only (S1, S2).
    enhance: bool = True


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


IssueCode = Literal[
    "GLARE", "BLUR", "UNDEREXPOSED", "OVEREXPOSED", "CORNERS_UNCERTAIN", "LOW_RESOLUTION"
]


class QualityIssue(Model):
    code: IssueCode
    # [x0, y0, x1, y1] as fractions of the result, where the issue is; None: everywhere.
    region: list[float] | None = None
    # For developers and logs; the app shows its own words for each code.
    tip: str


class Quality(Model):
    score: int = Field(ge=0, le=100)
    verdict: Literal["good", "retake"]
    issues: list[QualityIssue] = Field(default_factory=list)


class DigitizeResponse(Model):
    corners: list[Point]
    # 1 when the person placed the corners; from detection otherwise (0: not found).
    corner_confidence: float
    # Found corners with the blank margin (paper, mat, backdrop) round the work included;
    # None when there is no such margin or the corners came from the person.
    alternate_corners: list[Point] | None = None
    aspect_source: Literal["user", "camera", "quad"]
    # A calibration card beside the work (ROADMAP 9.6c): "used" for the colour, or found
    # but "unusable"; None without one.
    calibration_card: Literal["used", "unusable"] | None = None
    width: int
    height: int
    # Of the JPEG that was uploaded, so the API can record it without downloading it.
    bytes: int
    sha256: str
    params: dict
    quality: Quality
    timings_ms: dict[str, float]
    pipeline_version: str


__all__ = ["DigitizeRequest", "DigitizeResponse"]
