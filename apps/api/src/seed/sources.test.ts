import { describe, expect, it } from 'vitest';

import { metadataUrl, parseAic, parseMet } from './sources';

// Trimmed real responses (AIC 16733, Met 335621).
const AIC = {
  data: {
    id: 16733,
    title: 'Road in Provence',
    artist_title: 'Paul Cezanne',
    date_display: 'c. 1885',
    credit_line: 'Gift of Marshall Field',
    is_public_domain: true,
    image_id: 'abc-123',
  },
  config: { iiif_url: 'https://www.artic.edu/iiif/2', website_url: 'https://www.artic.edu' },
};

const MET = {
  objectID: 335621,
  isPublicDomain: true,
  title: 'Landscape',
  artistDisplayName: 'Johan Barthold Jongkind',
  objectDate: '1877',
  creditLine: 'Bequest of Miss Adelaide Milton de Groot (1876-1967), 1967',
  objectURL: 'https://www.metmuseum.org/art/collection/search/335621',
  primaryImage: 'https://images.metmuseum.org/CRDImages/dp/original/DP1.jpg',
  primaryImageSmall: 'https://images.metmuseum.org/CRDImages/dp/web-large/DP1.jpg',
  dimensions: '8 x 19 3/16 in. (20.3 x 48.8 cm)',
};

describe('museum sources', () => {
  it('asks each museum for the right record', () => {
    expect(metadataUrl('aic', 16733)).toMatch(
      /^https:\/\/api\.artic\.edu\/api\/v1\/artworks\/16733\?fields=.*is_public_domain/,
    );
    expect(metadataUrl('met', 335621)).toBe(
      'https://collectionapi.metmuseum.org/public/collection/v1/objects/335621',
    );
  });

  it('reads an AIC record: attribution, CC0, IIIF images largest first', () => {
    expect(parseAic(AIC)).toEqual({
      publicDomain: true,
      title: 'Road in Provence',
      artist: 'Paul Cezanne',
      date: 'c. 1885',
      creditLine: 'Gift of Marshall Field',
      pageUrl: 'https://www.artic.edu/artworks/16733',
      imageUrls: [
        'https://www.artic.edu/iiif/2/abc-123/full/!3000,3000/0/default.jpg',
        'https://www.artic.edu/iiif/2/abc-123/full/1686,/0/default.jpg',
        'https://www.artic.edu/iiif/2/abc-123/full/843,/0/default.jpg',
      ],
      license: 'CC0-1.0',
    });
  });

  it('reads a Met record, original image first', () => {
    expect(parseMet(MET)).toMatchObject({
      publicDomain: true,
      artist: 'Johan Barthold Jongkind',
      pageUrl: MET.objectURL,
      imageUrls: [MET.primaryImage, MET.primaryImageSmall],
    });
  });

  it('reports works that are not public domain or have no image', () => {
    const aic = parseAic({
      ...AIC,
      data: { ...AIC.data, is_public_domain: false, image_id: null },
    });
    expect(aic.publicDomain).toBe(false);
    expect(aic.imageUrls).toEqual([]);

    const met = parseMet({
      ...MET,
      isPublicDomain: false,
      primaryImage: '',
      primaryImageSmall: '',
    });
    expect(met.publicDomain).toBe(false);
    expect(met.imageUrls).toEqual([]);
    expect(parseMet({ ...MET, artistDisplayName: '' }).artist).toBeNull();
  });

  it('rejects a response that is not a museum record', () => {
    expect(() => parseAic({ error: 'not found' })).toThrow();
    expect(() => parseMet({ message: 'Not a valid object' })).toThrow();
  });
});
