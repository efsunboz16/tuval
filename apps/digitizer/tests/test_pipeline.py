import numpy as np
import pytest

from pipeline import Hints, digitize
from pipeline.geometry import QuadInvalidError, check_quad, frame_quad, sized_output
from pipeline.ingest import FrameInvalidError, decode
from pipeline.output import encode_jpeg
from tests.images import decode_jpeg, jpeg_bytes, with_orientation


def test_decode_turns_the_photo_upright(pattern):
    # Orientation 6: the stored pixels are turned 90° anticlockwise; viewers turn them back.
    stored = np.rot90(pattern, k=1).copy()
    upright = decode(with_orientation(jpeg_bytes(stored), 6))
    assert upright.shape == pattern.shape
    assert np.abs(upright.astype(int) - pattern.astype(int)).mean() < 6


@pytest.mark.parametrize("data", [b"", b"not an image", b"\xff\xd8\xff\xe0garbage"])
def test_decode_refuses_non_images(data):
    with pytest.raises(FrameInvalidError):
        decode(data)


def test_encode_jpeg_has_no_exif(pattern):
    data = encode_jpeg(pattern)
    assert data[:2] == b"\xff\xd8"
    assert b"Exif" not in data[:4096]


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


def test_sized_output_prefers_the_typed_size():
    quad = frame_quad(400, 300)
    assert sized_output(quad, 4096, None) == ((400, 300), "quad")
    assert sized_output(quad, 4096, (30.0, 60.0)) == ((400, 200), "user")
    assert sized_output(quad, 4096, (60.0, 30.0)) == ((200, 400), "user")
    assert sized_output(quad * 20, 4096, (30.0, 60.0)) == ((4096, 2048), "user")


def test_digitize_flattens_the_marked_quad(pattern):
    # The pattern pasted into a bigger photo; the hint marks exactly where.
    photo = np.full((500, 700, 3), 90, np.uint8)
    photo[100:400, 150:550] = pattern
    corners = np.array([[150, 100], [550, 100], [550, 400], [150, 400]], dtype=float)
    result = digitize([jpeg_bytes(photo)], Hints(corners=corners), 4096)
    out = decode_jpeg(result.jpeg)
    assert (result.width, result.height) == (400, 300) == (out.shape[1], out.shape[0])
    assert result.aspect_source == "quad"
    assert np.abs(out.astype(int) - pattern.astype(int)).mean() < 8
    assert result.params["S1"]["source"] == "hint"
    assert set(result.timings_ms) == {"S0", "S1", "S2", "S7"}


def test_digitize_without_corners_keeps_the_frame_and_caps_the_long_edge(pattern):
    result = digitize([jpeg_bytes(pattern)], Hints(physical_size=(30, 30)), 256)
    assert (result.width, result.height) == (256, 256)
    assert result.aspect_source == "user"
    assert result.params["S1"]["source"] == "frame"
    assert result.corners.tolist() == frame_quad(400, 300).tolist()
