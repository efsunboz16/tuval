import numpy as np
import pytest

from pipeline.params import load_params
from pipeline.srgb import luminance, to_linear, to_srgb


def test_round_trip_is_exact():
    levels = np.arange(256, dtype=np.uint8)
    assert (to_srgb(to_linear(levels)) == levels).all()


def test_known_values():
    assert to_linear(np.array([0, 255], np.uint8)) == pytest.approx([0.0, 1.0])
    assert to_linear(np.array([128], np.uint8))[0] == pytest.approx(0.2159, abs=1e-4)
    assert luminance(np.ones(3, np.float32)) == pytest.approx(1.0)
    assert to_srgb(np.array([-1.0, 2.0])).tolist() == [0, 255]


def test_params_have_every_stage_and_are_copies():
    a = load_params("1.0.0")
    assert {"S1", "S2", "S3", "S4", "S6", "S7", "S8", "surround"} <= set(a)
    a["S3"]["strength"] = 0
    assert load_params("1.0.0")["S3"]["strength"] != 0
