import { describe, expect, it, vi } from 'vitest';

import { testLogger } from '../test/app';
import { createRevalidator, tagsFor } from './revalidate';

const ID = '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f70';
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('tagsFor', () => {
  it('maps a work to its page and its artist, and to public lists while it is public', () => {
    expect(
      tagsFor({ type: 'artwork', artworkId: ID, username: 'efsun', inGallery: false }),
    ).toEqual([`artwork:${ID}`, 'profile:efsun']);
    expect(tagsFor({ type: 'artwork', artworkId: ID, username: 'efsun', inGallery: true })).toEqual(
      [`artwork:${ID}`, 'profile:efsun', 'home', 'gallery', 'search', 'posts'],
    );
  });

  it('maps a portfolio change to its page only, and an artist change everywhere', () => {
    expect(tagsFor({ type: 'portfolio', username: 'efsun' })).toEqual(['profile:efsun']);
    expect(tagsFor({ type: 'artist', usernames: ['eski', 'yeni'] })).toEqual([
      'profile:eski',
      'profile:yeni',
      'home',
      'gallery',
      'search',
      'posts',
    ]);
  });

  it('maps a club change to its page, and to the directory and lists while it is listed', () => {
    expect(tagsFor({ type: 'club', slug: 'resim-k3f9', listed: false })).toEqual([
      'club:resim-k3f9',
    ]);
    expect(tagsFor({ type: 'club', slug: 'resim-k3f9', listed: true })).toEqual([
      'club:resim-k3f9',
      'clubs',
      'search',
      'posts',
      'home',
    ]);
  });

  it('maps a post to its club’s page, and to the magazine while it is there', () => {
    expect(tagsFor({ type: 'post', clubSlug: 'resim-k3f9', inMagazine: false })).toEqual([
      'club:resim-k3f9',
    ]);
    expect(tagsFor({ type: 'post', clubSlug: 'resim-k3f9', inMagazine: true })).toEqual([
      'club:resim-k3f9',
      'posts',
      'home',
    ]);
    expect(tagsFor({ type: 'post', clubSlug: null, inMagazine: true })).toEqual(['posts', 'home']);
  });

  it('maps a competition to its club’s page, and to the lists while the club is listed', () => {
    expect(tagsFor({ type: 'competition', clubSlug: 'resim-k3f9', listed: false })).toEqual([
      'club:resim-k3f9',
    ]);
    expect(tagsFor({ type: 'competition', clubSlug: 'resim-k3f9', listed: true })).toEqual([
      'club:resim-k3f9',
      'competitions',
      'home',
    ]);
  });
});

describe('createRevalidator', () => {
  const setup = (overrides: { url?: string; secret?: string; fetch?: typeof fetch } = {}) => {
    const fetch =
      overrides.fetch ?? vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response(null)));
    const logger = { ...testLogger, info: vi.fn(), warn: vi.fn() } as unknown as typeof testLogger;
    const revalidator = createRevalidator({
      url: 'url' in overrides ? overrides.url : 'http://web/internal/revalidate',
      secret: 'secret' in overrides ? overrides.secret : 's3cret',
      logger,
      fetch,
    });
    return {
      revalidator,
      fetch: fetch as ReturnType<typeof vi.fn<typeof globalThis.fetch>>,
      logger,
    };
  };

  it('posts the tags of one tick together, once each, with the secret', async () => {
    const { revalidator, fetch } = setup();
    const listener = vi.fn();
    revalidator.onTags(listener);
    revalidator.notify({ type: 'portfolio', username: 'efsun' });
    revalidator.notify({ type: 'artist', usernames: ['efsun'] });
    await tick();

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe('http://web/internal/revalidate');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer s3cret');
    const tags = ['profile:efsun', 'home', 'gallery', 'search', 'posts'];
    expect(JSON.parse(init?.body as string)).toEqual({ tags });
    expect(listener).toHaveBeenCalledWith(tags);

    revalidator.notify({ type: 'portfolio', username: 'deniz' });
    await tick();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('logs a refused or failed delivery instead of throwing', async () => {
    const refused = setup({ fetch: () => Promise.resolve(new Response(null, { status: 401 })) });
    refused.revalidator.notify({ type: 'portfolio', username: 'efsun' });
    await tick();
    await tick();
    expect(refused.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ status: 401 }),
      'revalidate: web refused',
    );

    const down = setup({ fetch: () => Promise.reject(new Error('ECONNREFUSED')) });
    down.revalidator.notify({ type: 'portfolio', username: 'efsun' });
    await tick();
    await tick();
    expect(down.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ['profile:efsun'] }),
      'revalidate: web unreachable',
    );
  });

  it('sends nothing without a URL or a secret, but still tells local listeners', async () => {
    const { revalidator, fetch } = setup({ secret: undefined });
    const listener = vi.fn();
    revalidator.onTags(listener);
    revalidator.notify({ type: 'portfolio', username: 'efsun' });
    await tick();
    expect(fetch).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledWith(['profile:efsun']);
  });
});
