import { describe, expect, it } from 'vitest';

import { largestPictureSize } from './picture-size';

describe('largestPictureSize', () => {
  it('picks the most pixels, not the widest', () => {
    expect(largestPictureSize(['1920x1080', '4000x3000', '4608x2592', '640x480'])).toBe(
      '4000x3000',
    );
  });

  it('falls back to the full-sensor preset, or the camera default', () => {
    expect(largestPictureSize(['High', 'Photo', 'Medium'])).toBe('Photo');
    expect(largestPictureSize([])).toBeUndefined();
  });
});
