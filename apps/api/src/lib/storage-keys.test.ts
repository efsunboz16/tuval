import { describe, expect, it } from 'vitest';

import {
  artworkVariantKey,
  artworkVariantPrefix,
  avatarKey,
  clubImageKey,
  coverKey,
  originalKey,
  originalPrefix,
  parseUploadKey,
  postImageKey,
  rawFrameKey,
  rawFramePrefix,
  digitizedKey,
  digitizedPrefix,
  sha8,
  uploadKey,
} from './storage-keys';

const USER = '0190f5a2-7c1e-7b3a-9d4e-1a2b3c4d5e6f';
const ARTWORK = '0190f5a2-7c1e-7b3a-9d4e-aaaaaaaaaaaa';
const OTHER = '0190f5a2-7c1e-7b3a-9d4e-bbbbbbbbbbbb';

describe('storage keys (ARCHITECTURE.md §8.3)', () => {
  it('hashes content into 8 hex characters', () => {
    const hash = sha8(new TextEncoder().encode('tuval'));
    expect(hash).toMatch(/^[0-9a-f]{8}$/);
    expect(sha8(new TextEncoder().encode('tuval'))).toBe(hash);
    expect(sha8(new TextEncoder().encode('tuval!'))).not.toBe(hash);
  });

  it('builds every key in the documented layout', () => {
    expect(uploadKey(USER, 'artwork', OTHER)).toBe(`uploads/${USER}/artwork/${OTHER}`);
    expect(uploadKey(USER, 'avatar')).toMatch(new RegExp(`^uploads/${USER}/avatar/[0-9a-f-]{36}$`));
    expect(originalKey(USER, ARTWORK, 'abcdef12')).toBe(
      `originals/${USER}/${ARTWORK}/abcdef12.jpg`,
    );
    expect(rawFrameKey(ARTWORK, 3)).toBe(`raw/${ARTWORK}/frame-3.jpg`);
    expect(rawFramePrefix(ARTWORK)).toBe(`raw/${ARTWORK}/`);
    expect(digitizedKey(ARTWORK, 2)).toBe(`digitized/${ARTWORK}/run-2.jpg`);
    expect(digitizedPrefix(ARTWORK)).toBe(`digitized/${ARTWORK}/`);
    expect(artworkVariantKey(ARTWORK, 'w640', 'abcdef12', 'avif')).toBe(
      `art/${ARTWORK}/w640-abcdef12.avif`,
    );
    expect(artworkVariantKey(ARTWORK, 'og', 'abcdef12', 'jpg')).toBe(
      `art/${ARTWORK}/og-abcdef12.jpg`,
    );
    expect(artworkVariantKey(ARTWORK, 'w640', 'abcdef12', 'avif')).toMatch(
      new RegExp(`^${artworkVariantPrefix(ARTWORK)}`),
    );
    expect(avatarKey(USER, 'abcdef12')).toBe(`avatars/${USER}/abcdef12.webp`);
    expect(coverKey(USER, 'abcdef12')).toBe(`covers/${USER}/abcdef12.webp`);
    expect(clubImageKey(OTHER, 'logo', 'abcdef12')).toBe(`clubs/${OTHER}/logo-abcdef12.webp`);
    expect(postImageKey(OTHER, 'abcdef12')).toBe(`posts/${OTHER}/abcdef12.webp`);
  });

  it('refuses IDs and hashes that could leave their folder', () => {
    expect(() => uploadKey('../../etc', 'avatar')).toThrow();
    expect(() => originalKey(USER, `${ARTWORK}/..`, 'abcdef12')).toThrow();
    expect(() => avatarKey(USER, '../x')).toThrow();
    expect(() => artworkVariantKey(ARTWORK, 'w320', 'ABCDEF12', 'webp')).toThrow();
    expect(originalPrefix(USER, ARTWORK)).toBe(`originals/${USER}/${ARTWORK}/`);
    expect(() => originalPrefix(USER, '../x')).toThrow();
    expect(() => rawFrameKey(ARTWORK, -1)).toThrow();
    expect(() => rawFrameKey(ARTWORK, 1.5)).toThrow();
    expect(() => digitizedKey(ARTWORK, 0)).toThrow();
  });

  it('reads back only exact upload keys', () => {
    expect(parseUploadKey(`uploads/${USER}/artwork/${OTHER}`)).toEqual({
      userId: USER,
      purpose: 'artwork',
      uuid: OTHER,
    });
    expect(parseUploadKey(`uploads/${USER}/club-logo/${OTHER}`)?.purpose).toBe('club-logo');
    for (const key of [
      `uploads/${USER}/banner/${OTHER}`,
      `uploads/${USER}/avatar/${OTHER}/extra`,
      `uploads/${USER}/avatar/../../secret`,
      `originals/${USER}/${ARTWORK}/abcdef12.jpg`,
      `/uploads/${USER}/avatar/${OTHER}`,
      `uploads/${USER.toUpperCase()}/avatar/${OTHER}`,
      '',
    ]) {
      expect(parseUploadKey(key), key).toBeNull();
    }
  });
});
