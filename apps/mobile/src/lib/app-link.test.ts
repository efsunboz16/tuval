import { describe, expect, it } from 'vitest';

import { parseAppLink } from './app-link';

const upload = 'A'.repeat(21) + '_-' + 'b'.repeat(20);
const invite = 'k3F9'.repeat(5) + 'zZ';

describe('parseAppLink', () => {
  it.each([
    [`http://localhost:3000/m/yukle/${upload}`],
    [`https://tuval.app/m/yukle/${upload}`],
    [`https://tuval.app/m/yukle/${upload}/`],
    [`tuval://m/yukle/${upload}`],
    [`tuval:///m/yukle/${upload}`],
    [`  tuval://m/yukle/${upload}\n`],
  ])('reads the web QR code %s', (text) => {
    expect(parseAppLink(text)).toEqual({ kind: 'upload', token: upload });
  });

  it.each([[`https://tuval.app/davet/${invite}`], [`tuval://davet/${invite}`]])(
    'reads an invite %s',
    (text) => {
      expect(parseAppLink(text)).toEqual({ kind: 'invite', token: invite });
    },
  );

  it.each([
    ['https://tuval.app/etkinlikler/canli-cizim-k3f9'],
    ['http://localhost:3000/etkinlikler/canli-cizim-k3f9/'],
    ['tuval://etkinlikler/canli-cizim-k3f9'],
  ])('reads a live event %s', (text) => {
    expect(parseAppLink(text)).toEqual({ kind: 'live_event', slug: 'canli-cizim-k3f9' });
  });

  it.each([
    ['https://tuval.app/etkinlikler/canli-cizim-k3f9/oda'],
    ['tuval://etkinlikler/canli-cizim-k3f9/oda/'],
  ])('reads a live event room %s', (text) => {
    expect(parseAppLink(text)).toEqual({ kind: 'live_room', slug: 'canli-cizim-k3f9' });
  });

  it.each([
    ['https://tuval.app/etkinlikler/katil'],
    ['https://tuval.app/etkinlikler/katil/oda'],
    ['https://tuval.app/etkinlikler/a/oda/x'],
    ['https://tuval.app/etkinlikler/Canli_Cizim'],
    ['https://tuval.app/etkinlikler/a/sahne'],
    ['hello'],
    [''],
    ['https://tuval.app/'],
    [`https://tuval.app/m/yukle/${upload}x`],
    [`https://tuval.app/m/yukle/short`],
    [`https://tuval.app/davet/${invite}!`],
    [`https://tuval.app/davet/${invite}/more`],
    [`https://tuval.app/x/m/yukle/${upload}`],
    [`mailto:someone@example.com`],
  ])('ignores %s', (text) => {
    expect(parseAppLink(text)).toBeNull();
  });
});
