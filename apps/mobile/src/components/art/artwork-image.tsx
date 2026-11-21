import type { ArtworkImageData } from '@tuval/shared';
import { Image } from 'expo-image';
import { PixelRatio, StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { pickVariant } from '@/lib/images';
import { FADE_MS, radius } from '@/theme';

interface ArtworkImageProps {
  image: ArtworkImageData;
  alt: string;
  /** The box in points. The work is fitted inside it, never cropped (CLAUDE.md). */
  width: number;
  height?: number;
}

/**
 * An artwork picture (DESIGN.md §6): the ThumbHash first, then the pre-made file that
 * covers the box, fading in over 220 ms (none with reduced motion). Corners stay square.
 */
export function ArtworkImage({ image, alt, width, height }: ArtworkImageProps) {
  const reduceMotion = useReducedMotion();
  const boxHeight = height ?? width / image.aspectRatio;
  // The file must cover the fitted picture, which is narrower when the box is taller.
  const fittedWidth = Math.min(width, boxHeight * image.aspectRatio);
  const variant = pickVariant(image, fittedWidth, PixelRatio.get());

  return (
    <Image
      source={{ uri: variant.url }}
      placeholder={image.thumbhash ? { thumbhash: image.thumbhash } : null}
      placeholderContentFit="contain"
      contentFit="contain"
      transition={reduceMotion ? 0 : FADE_MS}
      cachePolicy="disk"
      accessible
      accessibilityLabel={alt}
      accessibilityIgnoresInvertColors
      style={[styles.image, { width, height: boxHeight }]}
    />
  );
}

const styles = StyleSheet.create({
  image: { borderRadius: radius.art },
});
