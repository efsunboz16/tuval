import sharp from 'sharp';

/** A landscape test picture: red with a blue band, carrying EXIF, GPS and a rotate flag. */
export async function testJpeg(
  width: number,
  height: number,
  { orientation }: { orientation?: number } = {},
): Promise<Buffer> {
  const band = await sharp({
    create: { width: Math.round(width / 4), height, channels: 3, background: '#1e3ca0' },
  })
    .png()
    .toBuffer();
  let image = sharp({ create: { width, height, channels: 3, background: '#c81428' } })
    .composite([{ input: band, left: 0, top: 0 }])
    .withExif({
      IFD0: { Make: 'TestCam', Model: 'Model X', Artist: 'Somebody' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '41/1 0/1 0/1' },
    });
  if (orientation !== undefined) image = image.withMetadata({ orientation });
  return image.jpeg({ quality: 90 }).toBuffer();
}

/** Whether an encoded image still carries anything identifying. */
export async function metadataOf(body: Uint8Array) {
  const meta = await sharp(body).metadata();
  return { exif: meta.exif, icc: meta.icc, xmp: meta.xmp, orientation: meta.orientation };
}
