import numpy as np
import pytest


@pytest.fixture
def pattern() -> np.ndarray:
    """A 300×400 test 'artwork': colour ramps, blocks and lines, sRGB uint8."""
    h, w = 300, 400
    y, x = np.mgrid[0:h, 0:w]
    image = np.zeros((h, w, 3), np.uint8)
    image[..., 0] = (x / w * 200 + 30).astype(np.uint8)
    image[..., 1] = (y / h * 180 + 40).astype(np.uint8)
    image[..., 2] = 120
    image[60:140, 80:200] = (200, 60, 50)
    image[180:260, 220:360] = (40, 90, 160)
    image[::25, :] = (20, 20, 25)
    image[:, ::40] = (240, 235, 220)
    return image
