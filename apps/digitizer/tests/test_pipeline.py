import io

import numpy as np
import pytest
from PIL import Image

from pipeline import PIPELINE_VERSION, Hints, QuadInvalidError, digitize, process
from pipeline.params import load_params
from tests.images import jpeg_bytes
from tests.scenes import QUAD, scene

LAMP = (1.25, 1.0, 0.62)


@pytest.fixture
def photo(pattern) -> np.ndarray:
    return scene(pattern, wall=(200, 200, 200), gradient=(0.4, 0.0), cast=LAMP, noise=1.0)


def test_the_persons_corners_win(photo):
    hint = QUAD + np.array([2.0, -1.0])
    result = process(photo, Hints(corners=hint), 4096)
    assert result.corners.tolist() == hint.tolist()
    assert result.corner_confidence == 1.0
    assert result.params["S1"] == {"source": "hint"}


def test_finds_the_corners_without_a_hint(photo):
    result = process(photo, Hints(), 4096)
    assert np.linalg.norm(result.corners - QUAD, axis=1).max() < 4
    assert result.params["S1"]["source"] == "detected"
    assert result.corner_confidence > 0.5


def test_records_every_stage(photo):
    result = process(photo, Hints(physical_size=(30.0, 40.0)), 4096)
    record = result.params
    assert record["version"] == PIPELINE_VERSION
    assert {"S1", "S2", "S3", "S4", "S6", "S7", "input"} <= set(record)
    assert record["S2"]["aspectSource"] == result.aspect_source == "user"
    assert result.width / result.height == pytest.approx(40 / 30, rel=0.01)
    assert set(result.timings_ms) == {"S1", "S2", "S3", "S4", "S6", "S8"}
    assert 0 <= result.quality["score"] <= 100


def test_enhancement_off_keeps_geometry_only(photo):
    plain = process(photo, Hints(corners=QUAD, enhance=False), 4096)
    full = process(photo, Hints(corners=QUAD), 4096)
    assert plain.params["enhance"] is False
    assert "S3" not in plain.params and "S4" not in plain.params
    assert set(plain.timings_ms) == {"S1", "S2", "S8"}
    assert plain.image.shape == full.image.shape
    # The lamp's cast stays without enhancement and mostly goes with it.
    r_over_b = lambda image: image[..., 0].mean() / image[..., 2].mean()  # noqa: E731
    assert r_over_b(plain.image) > r_over_b(full.image) * 1.1


def test_bad_corners_are_refused(photo):
    with pytest.raises(QuadInvalidError):
        process(photo, Hints(corners=QUAD[[0, 2, 1, 3]]), 4096)


def test_params_can_be_overridden(photo):
    params = load_params(PIPELINE_VERSION)
    params["S3"]["enabled"] = False
    result = process(photo, Hints(corners=QUAD), 4096, params)
    assert result.params["S3"] == {"applied": False, "reason": "off"}


def test_digitize_decodes_and_encodes(photo):
    result = digitize([jpeg_bytes(photo)], Hints(corners=QUAD), 256)
    assert max(result.width, result.height) == 256
    assert result.params["framesUsed"] == 1
    assert {"S0", "S7"} <= set(result.timings_ms)
    image = Image.open(io.BytesIO(result.jpeg))
    assert image.size == (result.width, result.height)
    assert "icc_profile" in image.info


def test_uses_the_phones_suggestion_and_says_so(photo):
    result = process(photo, Hints(suggested_corners=QUAD + 5.0), 4096)
    assert np.linalg.norm(result.corners - QUAD, axis=1).max() < 4
    assert result.params["S1"]["source"] == "detected"
    assert result.params["S1"]["suggested"] is True


def test_a_suggestion_elsewhere_asks_to_check_the_corners(photo):
    # The camera saw a quad in the photo's corner, away from the work (ROADMAP 12.3a).
    elsewhere = np.array([[10, 10], [150, 12], [148, 120], [12, 118]], dtype=np.float64)
    result = process(photo, Hints(suggested_corners=elsewhere), 4096)
    assert np.linalg.norm(result.corners - QUAD, axis=1).max() < 4
    assert result.params["S1"]["suggestionOverlap"] < 0.5
    assert "CORNERS_UNCERTAIN" in [issue["code"] for issue in result.quality["issues"]]
    # Corners in doubt are never "looks good".
    assert result.quality["verdict"] == "retake"
    agreeing = process(photo, Hints(suggested_corners=QUAD + 5.0), 4096)
    assert agreeing.params["S1"]["suggestionOverlap"] > 0.9
    assert "CORNERS_UNCERTAIN" not in [issue["code"] for issue in agreeing.quality["issues"]]
    assert agreeing.quality["verdict"] == "good"


def test_ignores_a_broken_suggestion(photo):
    # Corners outside the photo (a stale detection): not an error, just not used.
    broken = np.array([[-500, -500], [5000, -500], [5000, 5000], [-500, 5000]], dtype=np.float64)
    result = process(photo, Hints(suggested_corners=broken), 4096)
    assert result.params["S1"]["suggested"] is False
    assert np.linalg.norm(result.corners - QUAD, axis=1).max() < 4
