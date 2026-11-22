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
