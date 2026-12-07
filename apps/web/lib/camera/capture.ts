/** The parts of ImageCapture used here (Chrome; not in TypeScript's DOM types). */
interface PhotoTaker {
  takePhoto(): Promise<Blob>;
}
type ImageCaptureConstructor = new (track: MediaStreamTrack) => PhotoTaker;

async function dimensionsOf(blob: Blob): Promise<{ width: number; height: number } | null> {
  try {
    // Drawn as the photo says it is held (EXIF), the way it will be prepared and sent.
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/** The video's current picture at its full size, as a JPEG. */
async function videoFrame(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext('2d');
  if (!context || canvas.width === 0) throw new Error('no picture yet');
  context.drawImage(video, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.95),
  );
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('the picture could not be encoded');
  return blob;
}

/**
 * The shot (ROADMAP 12.2): where the browser can (Chrome on Android), the camera's own
 * still photo, at its full resolution; otherwise (Safari) the video's picture as it is.
 * A still that comes out held the other way from the video is not used: the live corners
 * would not fit it, and which way to turn it cannot be told.
 */
export async function takePicture(video: HTMLVideoElement, stream: MediaStream): Promise<File> {
  const track = stream.getVideoTracks()[0];
  const Capture = (globalThis as { ImageCapture?: ImageCaptureConstructor }).ImageCapture;
  if (Capture && track) {
    try {
      const still = await new Capture(track).takePhoto();
      const size = await dimensionsOf(still);
      const portraitVideo = video.videoHeight > video.videoWidth;
      if (size && size.height > size.width === portraitVideo) {
        return new File([still], 'camera.jpg', { type: still.type || 'image/jpeg' });
      }
    } catch {
      // Not supported for this camera, or busy: the video's picture will do.
    }
  }
  return new File([await videoFrame(video)], 'camera.jpg', { type: 'image/jpeg' });
}
