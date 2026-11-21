import type { ArtworkSummary } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { altText, dimensions, technique } from './artwork-text';

const work = {
  title: 'Kumru',
  medium: 'suluboya',
  mediumNote: null,
  surface: 'kagit',
  heightCm: 42,
  widthCm: 29.7,
  depthCm: null,
  artist: { username: 'ada', firstName: 'Ada', lastName: 'Deniz' },
} as unknown as ArtworkSummary;

describe('wall label text', () => {
  it('composes the technique line like the web', () => {
    expect(technique(work)).toBe('Kâğıt üzerine suluboya');
    expect(technique({ ...work, surface: 'diger' })).toBe('Suluboya');
    expect(technique({ ...work, mediumNote: 'Ayva yaprağı' })).toBe('Ayva yaprağı');
  });

  it('writes dimensions height first with a Turkish decimal comma', () => {
    expect(dimensions(work)).toBe('42 × 29,7 cm');
    expect(dimensions({ ...work, depthCm: 3 })).toBe('42 × 29,7 × 3 cm');
    expect(dimensions({ ...work, widthCm: null })).toBeNull();
  });

  it('builds the alt text', () => {
    expect(altText(work)).toBe('Kumru, Ada Deniz, Kâğıt üzerine suluboya');
  });
});
