"""S1's segmentation model (ROADMAP 9.7): mask to quad, and how S1 weighs it."""

import cv2
import numpy as np
import pytest

from pipeline import PIPELINE_VERSION, Hints, process
from pipeline.detect import detect, overlap
from pipeline.params import load_params
from pipeline.segment import _order, mask_to_quad, model_path, segment
from tests.scenes import PHOTO_SIZE, QUAD, flat_work, scene

PARAMS = load_params(PIPELINE_VERSION)
ML = PARAMS["S1ml"]
HAS_MODEL = model_path(ML).exists()


def drawn_mask(quad: np.ndarray, size=(400, 300)) -> np.ndarray:
    mask = np.zeros((size[1], size[0]), np.float32)
    cv2.fillConvexPoly(mask, np.round(quad).astype(np.int32), 1.0)
    return mask


def test_corners_are_ordered_from_the_top_left_clockwise():
    shuffled = np.array([[300.0, 250.0], [40.0, 30.0], [50.0, 260.0], [350.0, 20.0]])
    np.testing.assert_array_equal(
        _order(shuffled), [[40.0, 30.0], [350.0, 20.0], [300.0, 250.0], [50.0, 260.0]]
    )


def test_a_quad_mask_gives_its_quad_back():
    quad = np.array([[60.0, 40.0], [330.0, 55.0], [310.0, 250.0], [45.0, 230.0]])
    found, iou = mask_to_quad(drawn_mask(quad), ML)
    assert found is not None
    assert np.abs(found - quad).max() <= 2
    assert iou > 0.98


def test_the_largest_region_counts_and_specks_do_not():
    quad = np.array([[60.0, 40.0], [330.0, 55.0], [310.0, 250.0], [45.0, 230.0]])
    mask = drawn_mask(quad)
    mask[5:15, 370:390] = 1.0  # a speck elsewhere
    found, _ = mask_to_quad(mask, ML)
    assert found is not None and np.abs(found - quad).max() <= 2
    found, iou = mask_to_quad(np.zeros((300, 400), np.float32), ML)
    assert found is None and iou == 0


def test_a_rounded_mask_still_gives_four_corners_and_a_lower_fit():
    blob = np.zeros((300, 400), np.float32)
    cv2.ellipse(blob, (200, 150), (150, 100), 0, 0, 360, 1.0, -1)
    found, iou = mask_to_quad(blob, ML)
    assert found is not None and found.shape == (4, 2)
    assert iou < 0.9  # an oval is not a quad: S1 does not trust it


def test_without_the_model_file_s1_is_classic():
    photo = scene(flat_work((180, 60, 50)))
    found = segment(photo, {**ML, "model": "missing.onnx"})
    assert found.quad is None and found.notes == {"skipped": "model missing"}
    result = process(photo, Hints(), 1200, {**PARAMS, "S1ml": {**ML, "model": "missing.onnx"}})
    assert result.params["S1"]["learned"] == {"skipped": "model missing"}
    assert overlap(result.corners, QUAD, PHOTO_SIZE) > 0.95


def test_a_trusted_learned_quad_stands_when_no_candidate_agrees():
    # A red work at QUAD, and the model sure of a quad elsewhere the classic detector
    # finds nothing at: the model's quad is taken, fitted to what edges there are.
    elsewhere = np.array([[20.0, 20.0], [150.0, 25.0], [148.0, 100.0], [22.0, 95.0]])
    photo = scene(flat_work((180, 60, 50)), noise=1.0)
    found = detect(photo, PARAMS["S1"], learned=elsewhere, learned_confidence=0.99)
    assert found.method == "learned"
    assert overlap(found.corners, elsewhere, PHOTO_SIZE) > 0.9


def test_a_sure_model_stands_in_when_nothing_is_found():
    blank = np.full((PHOTO_SIZE[1], PHOTO_SIZE[0], 3), (225, 223, 218), np.uint8)
    assert detect(blank, PARAMS["S1"]).method == "none"
    found = detect(blank, PARAMS["S1"], learned=QUAD, learned_confidence=0.9)
    assert found.method == "learned"
    unsure = detect(blank, PARAMS["S1"], learned=QUAD, learned_confidence=0.5)
    assert unsure.method == "none"


def test_an_unsure_learned_quad_only_helps_the_candidates_it_agrees_with():
    photo = scene(flat_work((180, 60, 50)), noise=1.0)
    plain = detect(photo, PARAMS["S1"])
    helped = detect(photo, PARAMS["S1"], learned=QUAD, learned_confidence=0.5)
    assert "+learned" in helped.method
    np.testing.assert_allclose(helped.corners, plain.corners, atol=1)


@pytest.mark.skipif(not HAS_MODEL, reason="no model file in models/ (train/ makes one)")
def test_the_model_finds_a_work_on_a_wall(pattern):
    quad = QUAD * 2
    photo = scene(pattern, quad, (1600, 1200), noise=1.0)
    found = segment(photo, ML)
    assert found.quad is not None
    assert overlap(found.quad, quad, (1600, 1200)) > 0.9
    # The result says which model file made it.
    assert found.notes["model"] == ML["model"] and len(found.notes["sha256"]) == 16


def test_opening_cuts_a_band_joined_by_a_thin_bridge():
    # The work's region and, joined to it by a 3 px bridge, a thin band (a frame's edge
    # the network half-believes): without opening the band drags two corners up.
    quad = np.array([[60.0, 60.0], [340.0, 60.0], [340.0, 260.0], [60.0, 260.0]])
    mask = drawn_mask(quad)
    mask[20:28, 60:340] = 1.0  # the band
    mask[28:60, 198:201] = 1.0  # the bridge
    loose, _ = mask_to_quad(mask, {**ML, "opening": 0.0})
    cut, _ = mask_to_quad(mask, {**ML, "opening": 0.03})
    assert loose is not None and cut is not None
    assert np.abs(loose - quad).max() > 20
    assert np.abs(cut - quad).max() <= 6


def test_skew_tells_a_picture_on_its_sheet_from_a_skewed_patch():
    from pipeline.detect import _skew

    sheet = np.array([[100.0, 80.0], [700.0, 120.0], [680.0, 520.0], [90.0, 500.0]])
    # The picture with a margin all round, under the same perspective: parallel.
    to_sheet = cv2.getPerspectiveTransform(
        np.float32([[0, 0], [1, 0], [1, 1], [0, 1]]), sheet.astype(np.float32)
    )
    picture = cv2.perspectiveTransform(
        np.float32([[[0.1, 0.12], [0.9, 0.12], [0.9, 0.8], [0.1, 0.8]]]), to_sheet
    )[0]
    assert _skew(picture, sheet) < 0.01
    patch = np.array([[150.0, 120.0], [260.0, 115.0], [420.0, 400.0], [140.0, 440.0]])
    assert _skew(patch, sheet) > 0.2
