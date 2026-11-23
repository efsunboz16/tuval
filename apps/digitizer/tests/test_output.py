import io

import numpy as np
from PIL import Image, ImageCms

from pipeline.output import encode_jpeg, srgb_profile


def test_jpeg_carries_an_srgb_profile_and_no_exif(pattern):
    data = encode_jpeg(pattern)
    image = Image.open(io.BytesIO(data))
    assert image.format == "JPEG"
    assert image.info["icc_profile"] == srgb_profile()
    profile = ImageCms.ImageCmsProfile(io.BytesIO(srgb_profile()))
    assert ImageCms.getProfileDescription(profile).startswith("sRGB")
    assert "exif" not in image.info
    assert b"Exif" not in data[:4096]


def test_jpeg_keeps_full_colour_resolution(pattern):
    image = Image.open(io.BytesIO(encode_jpeg(pattern)))
    # 4:4:4: every pixel keeps its own colour (art has fine coloured lines).
    assert image.layer[0][1:3] == image.layer[1][1:3] == (1, 1)
    out = np.asarray(image.convert("RGB")).astype(int)
    assert np.abs(out - pattern.astype(int)).mean() < 3
