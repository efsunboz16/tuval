import numpy as np
import pytest

from pipeline.ingest import FrameInvalidError, decode
from tests.images import jpeg_bytes, with_orientation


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
