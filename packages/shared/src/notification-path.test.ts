import { describe, expect, it } from 'vitest';

import { notificationAppPath } from './notification-path';

const club = { clubSlug: 'islak-kagit', clubName: 'Islak Kâğıt' };

describe('notificationAppPath', () => {
  it('opens what each notification is about', () => {
    expect(
      notificationAppPath({
        type: 'club.post_published',
        payload: { ...club, postSlug: 'sergi-k3f9', postTitle: 'Sergi' },
      }),
    ).toBe('magazin/sergi-k3f9');
    expect(
      notificationAppPath({
        type: 'club.join_requested',
        payload: { ...club, name: 'Ada Deniz', username: 'ada' },
      }),
    ).toBe('kulupler/yonetim/uyeler/islak-kagit');
    expect(
      notificationAppPath({
        type: 'competition.results',
        payload: { ...club, competitionSlug: 'kis-t7k2', competitionTitle: 'Kış', award: null },
      }),
    ).toBe('yarismalar/kis-t7k2');
    expect(
      notificationAppPath({
        type: 'artwork.processed',
        payload: { artworkTitle: 'Gece', artworkSlug: 'gece-a1b2', username: 'ada' },
      }),
    ).toBe('u/ada/gece-a1b2');
    expect(notificationAppPath({ type: 'artwork.failed', payload: { artworkTitle: 'Gece' } })).toBe(
      'duzenle/eserler',
    );
  });

  it('has nowhere to go for a closed report', () => {
    expect(
      notificationAppPath({ type: 'report.resolved', payload: { outcome: 'resolved' } }),
    ).toBeNull();
  });

  it('keeps odd characters inside their part of the path', () => {
    expect(
      notificationAppPath({
        type: 'invite.accepted',
        payload: { clubSlug: 'a/b', clubName: 'X', name: 'Y', username: 'y' },
      }),
    ).toBe('kulupler/a%2Fb');
  });
});
