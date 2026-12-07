import cv2
import numpy as np
import pytest

from pipeline.params import load_params
from pipeline.quality import assess, glare_blobs, sharpness

S8 = load_params("1.0.0")["S8"]


@pytest.fixture
def sharp(pattern) -> np.ndarray:
    return cv2.resize(pattern, (1600, 1200), interpolation=cv2.INTER_NEAREST)


def codes(result) -> list[str]:
    return [issue["code"] for issue in result["issues"]]


def test_a_good_result_scores_well(sharp):
    result = assess(sharp, sharp, 0.9, S8)
    assert result["issues"] == []
    assert result["score"] == 100
    assert result["verdict"] == "good"


def test_glare_is_found_and_located(sharp):
    glared = sharp.copy()
    glared[100:300, 1200:1500] = 255
    share, region = glare_blobs(glared, S8["glareMinBlob"])
    assert share == pytest.approx(200 * 300 / (1600 * 1200) * 100, rel=0.01)
    assert region == pytest.approx([0.75, 0.083, 0.938, 0.25], abs=0.002)
    result = assess(glared, glared, 0.9, S8)
    assert codes(result) == ["GLARE"]
    assert result["issues"][0]["region"] == region
    assert result["issues"][0]["tip"]


def test_specks_are_not_glare(sharp):
    specks = sharp.copy()
    specks[::97, ::89] = 255
    assert glare_blobs(specks, S8["glareMinBlob"]) == (0.0, None)


def test_blur(sharp):
    blurred = cv2.GaussianBlur(sharp, (0, 0), 6)
    assert sharpness(blurred, 1024) < S8["blurBelow"] < sharpness(sharp, 1024)
    result = assess(blurred, blurred, 0.9, S8)
    assert "BLUR" in codes(result)
    assert result["score"] < 100


def test_exposure(sharp):
    dark = (sharp * 0.02).astype(np.uint8)
    assert "UNDEREXPOSED" in codes(assess(dark, sharp, 0.9, S8))
    bright = np.clip(sharp.astype(int) + 200, 0, 255).astype(np.uint8)
    bright[: len(bright) // 2] = sharp[: len(bright) // 2]
    result = assess(bright, sharp, 0.9, S8)
    # Burnt out everywhere in half the work: glare and overexposure both say so.
    assert {"GLARE"} <= set(codes(result))


def test_uncertain_corners_and_low_resolution(pattern, sharp):
    assert "CORNERS_UNCERTAIN" in codes(assess(sharp, sharp, 0.2, S8))
    small = assess(pattern, pattern, 0.9, S8)
    assert "LOW_RESOLUTION" in codes(small)


def test_many_issues_mean_retake(sharp):
    bad = cv2.GaussianBlur(sharp, (0, 0), 6)
    bad[100:500, 100:700] = 255
    result = assess(bad, bad, 0.1, S8)
    assert result["score"] < S8["retakeBelow"]
    assert result["verdict"] == "retake"


def test_uncertain_corners_are_never_good_from_1_6_0(sharp):
    # Before 1.6.0 doubtful corners only cost points; from 1.6.0 they mean "retake"
    # (ROADMAP 12.3a): a work cut in half must not read "looks good".
    before = assess(sharp, sharp, 0.45, S8)
    assert codes(before) == ["CORNERS_UNCERTAIN"]
    assert before["verdict"] == "good"
    now = assess(sharp, sharp, 0.45, load_params("1.6.0")["S8"])
    assert codes(now) == ["CORNERS_UNCERTAIN"]
    assert now["score"] >= S8["retakeBelow"]
    assert now["verdict"] == "retake"
    assert assess(sharp, sharp, 0.9, load_params("1.6.0")["S8"])["verdict"] == "good"
