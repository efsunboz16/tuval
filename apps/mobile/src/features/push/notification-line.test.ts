import type { Notification } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { t } from '@/i18n';

import { notificationLine, screenOfNotification, screenOfPush } from './notification-line';

const club = { clubSlug: 'islak-kagit', clubName: 'Islak Kâğıt' };
const base = {
  id: '0195f0c8-0000-7000-8000-000000000001',
  read: false,
  createdAt: new Date().toISOString(),
};

const lineOf = (n: Notification) => {
  const { key, values } = notificationLine(n);
  return t(key, values);
};

describe('notificationLine', () => {
  it('writes each notification as the web does', () => {
    expect(
      lineOf({
        ...base,
        type: 'competition.results',
        payload: {
          ...club,
          competitionSlug: 'kis',
          competitionTitle: 'Kış Işığı',
          award: 'Birinci',
        },
      }),
    ).toBe('Kış Işığı yarışmasında ödül aldın: Birinci');
    expect(
      lineOf({
        ...base,
        type: 'competition.deadline_soon',
        payload: {
          ...club,
          competitionSlug: 'kis',
          competitionTitle: 'Kış Işığı',
          deadline: new Date().toISOString(),
          entered: false,
        },
      }),
    ).toBe('Kış Işığı yarışmasına katılmak için son gün yaklaşıyor.');
    expect(lineOf({ ...base, type: 'report.resolved', payload: { outcome: 'rejected' } })).toBe(
      'Şikâyetin incelendi; içerik kurallara uygun bulundu.',
    );
  });
});

describe('screenOfNotification', () => {
  it('opens the subject, or nothing', () => {
    expect(
      screenOfNotification({
        ...base,
        type: 'invite.accepted',
        payload: { ...club, name: 'Ada', username: 'ada' },
      }),
    ).toBe('/kulupler/islak-kagit');
    expect(
      screenOfNotification({ ...base, type: 'report.resolved', payload: { outcome: 'resolved' } }),
    ).toBeNull();
  });
});

describe('screenOfPush', () => {
  it('opens the path the push carries', () => {
    expect(screenOfPush({ notificationId: base.id, path: 'yarismalar/kis-t7k2' })).toEqual({
      path: '/yarismalar/kis-t7k2',
      notificationId: base.id,
    });
  });

  it('falls back to the list for no path, a strange path or unreadable data', () => {
    expect(screenOfPush({ notificationId: base.id, path: null }).path).toBe('/bildirimler');
    expect(screenOfPush({ notificationId: base.id, path: '//evil.example/x' }).path).toBe(
      '/bildirimler',
    );
    expect(screenOfPush({ notificationId: base.id, path: '../x' }).path).toBe('/bildirimler');
    expect(screenOfPush('nonsense')).toEqual({ path: '/bildirimler', notificationId: null });
  });
});
