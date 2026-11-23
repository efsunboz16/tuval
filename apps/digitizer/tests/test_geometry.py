import numpy as np
import pytest

from pipeline.geometry import (
    QuadInvalidError,
    camera_aspect,
    check_quad,
    frame_quad,
    order_corners,
    quad_area,
    quad_is_convex,
    sized_output,
)

S2 = {"focalRange": [0.4, 3.0]}


def pinhole_quad(ratio: float, pitch: float, yaw: float, size=(1600, 1200), focal=1300.0):
    """Corners of a ratio × 1 rectangle seen by a pinhole camera, TL TR BR BL."""
    w, h = size
    ry, rx = np.radians(yaw), np.radians(pitch)
    rot_y = np.array([[np.cos(ry), 0, np.sin(ry)], [0, 1, 0], [-np.sin(ry), 0, np.cos(ry)]])
    rot_x = np.array([[1, 0, 0], [0, np.cos(rx), -np.sin(rx)], [0, np.sin(rx), np.cos(rx)]])
    corners = np.array([[-ratio, -1, 0], [ratio, -1, 0], [ratio, 1, 0], [-ratio, 1, 0]]) / 2
    world = corners @ (rot_x @ rot_y).T + np.array([0, 0, 2.2])
    k = np.array([[focal, 0, w / 2], [0, focal, h / 2], [0, 0, 1]])
    projected = world @ k.T
    return projected[:, :2] / projected[:, 2:]


def test_order_corners_from_any_order():
    quad = np.array([[10, 10], [90, 12], [88, 70], [12, 68]], float)
    shuffled = quad[[2, 0, 3, 1]]
    assert np.allclose(order_corners(shuffled), quad)


def test_area_and_convexity():
    quad = frame_quad(400, 300)
    assert quad_area(quad) == pytest.approx(120000)
    assert quad_is_convex(quad)
    assert not quad_is_convex(quad[[0, 2, 1, 3]])


def test_check_quad_accepts_a_convex_quad_in_the_photo():
    check_quad(np.array([[10, 10], [390, 20], [380, 290], [5, 280]]), 400, 300)
    check_quad(frame_quad(400, 300), 400, 300)


@pytest.mark.parametrize(
    "quad",
    [
        [[10, 10], [380, 290], [390, 20], [5, 280]],  # crossed
        [[10, 10], [5, 280], [380, 290], [390, 20]],  # anticlockwise
        [[10, 10], [500, 20], [380, 290], [5, 280]],  # outside
        [[10, 10], [20, 10], [20, 20], [10, 20]],  # tiny
        [[10, 10], [390, 20], [380, 290]],  # three corners
    ],
)
def test_check_quad_refuses_bad_corners(quad):
    with pytest.raises(QuadInvalidError):
        check_quad(np.array(quad, dtype=float), 400, 300)


@pytest.mark.parametrize(("ratio", "pitch", "yaw"), [(1.5, 18, 12), (0.7, -15, 20), (1.0, 25, -8)])
def test_camera_aspect_recovers_the_true_ratio_and_focal(ratio, pitch, yaw):
    quad = pinhole_quad(ratio, pitch, yaw)
    found = camera_aspect(quad, 1600, 1200, (0.4, 3.0))
    assert found is not None
    assert found[0] == pytest.approx(ratio, rel=0.01)
    assert found[1] == pytest.approx(1300, rel=0.02)


def test_camera_aspect_gives_up_when_taken_straight_on():
    assert camera_aspect(frame_quad(400, 300), 400, 300, (0.4, 3.0)) is None


def test_sized_output_priority():
    quad = frame_quad(400, 300)
    size, source, notes = sized_output(quad, 4096, None)
    assert (size, source) == ((400, 300), "quad")
    assert notes["quadRatio"] == pytest.approx(4 / 3, rel=1e-3)
    assert sized_output(quad, 4096, (30.0, 60.0))[:2] == ((400, 200), "user")
    assert sized_output(quad * 20, 4096, (30.0, 60.0))[:2] == ((4096, 2048), "user")


def test_sized_output_uses_the_camera_without_a_typed_size():
    quad = pinhole_quad(1.5, 20, 15)
    size, source, notes = sized_output(quad, 4096, None, (1600, 1200), S2)
    assert source == "camera"
    assert size[0] / size[1] == pytest.approx(1.5, rel=0.01)
    # The quad alone would be off: that is what the camera estimate is for.
    assert abs(notes["quadRatio"] - 1.5) > 0.03


def test_sized_output_turns_round_a_size_typed_the_wrong_way():
    quad = pinhole_quad(1.5, 10, 5)
    size, source, notes = sized_output(quad, 4096, (45.0, 30.0), (1600, 1200), S2)
    assert source == "user"
    assert notes["sizeSwapped"] is True
    assert size[0] > size[1]
    # A typed ratio that differs a little is kept: the cm are more exact than the photo.
    size, source, notes = sized_output(quad, 4096, (30.0, 50.0), (1600, 1200), S2)
    assert "sizeSwapped" not in notes and source == "user"
    assert size[0] / size[1] == pytest.approx(5 / 3, rel=0.01)


def test_sized_output_ignores_a_size_far_from_the_photo():
    # 2:1 typed for a 3:2 work: a typo or the wrong quad. Forcing it would squash the work.
    quad = pinhole_quad(1.5, 10, 5)
    limited = {**S2, "userMaxDeviation": 1.25}
    size, source, notes = sized_output(quad, 4096, (30.0, 60.0), (1600, 1200), limited)
    assert source == "camera"
    assert notes["sizeIgnored"] == 2.0
    assert size[0] / size[1] == pytest.approx(1.5, rel=0.02)
    # Without the limit (1.0.0 parameters) the typed size still wins.
    assert sized_output(quad, 4096, (30.0, 60.0), (1600, 1200), S2)[1] == "user"
