import { describe, expect, it } from 'vitest';

import { defaultPortfolio } from './defaults';
import { decodePortfolioPreview, encodePortfolioPreview } from './preview';
import type { PortfolioData } from './schema';

describe('portfolio preview data', () => {
  it('survives the trip through the address, Turkish text included', () => {
    const data: PortfolioData = {
      ...defaultPortfolio(),
      content: [{ type: 'Text', props: { id: 'not', body: 'Çiçekli ağaç, İzmir’de öğle ışığı' } }],
    };
    const encoded = encodePortfolioPreview(data);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodePortfolioPreview(encoded)).toEqual(data);
  });

  it('reads anything else as "no preview", never throws', () => {
    expect(decodePortfolioPreview(undefined)).toBeNull();
    expect(decodePortfolioPreview('%%%')).toBeNull();
    expect(decodePortfolioPreview(btoa('{"root":{}}'))).toBeNull();
    const invalid = { ...defaultPortfolio(), root: { props: { wall: 'pembe' } } };
    expect(decodePortfolioPreview(btoa(JSON.stringify(invalid)))).toBeNull();
  });
});
