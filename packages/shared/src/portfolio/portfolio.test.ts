import { describe, expect, it } from 'vitest';

import { consentTypesFor, signupConsentsSchema } from '../schemas/auth';
import { defaultPortfolio } from './defaults';
import { migratePortfolio } from './migrate';
import { PORTFOLIO_SCHEMA_VERSION, portfolioDataSchema, WALLS } from './schema';

describe('defaultPortfolio', () => {
  it('is valid and starts on a white-cube wall hung salon style', () => {
    const data = defaultPortfolio();
    expect(portfolioDataSchema.parse(data)).toEqual(data);
    expect(data.root.props).toEqual({ wall: 'gesso', hanging: 'salon', label: 'kunye' });
    expect(data.content.map((block) => block.type)).toEqual([
      'Hero',
      'Gallery',
      'About',
      'Contact',
    ]);
  });

  it('returns a fresh object each time', () => {
    const first = defaultPortfolio();
    first.content.pop();
    expect(defaultPortfolio().content).toHaveLength(4);
  });
});

describe('portfolioDataSchema', () => {
  const base = defaultPortfolio();

  it('accepts every wall colour and every block type', () => {
    for (const wall of WALLS) {
      const data = { ...base, root: { props: { ...base.root.props, wall } } };
      expect(portfolioDataSchema.safeParse(data).success).toBe(true);
    }
    const all = {
      ...base,
      content: [
        ...base.content,
        {
          type: 'Featured',
          props: { id: 'f1', artworkId: '019a8f2e-7c3b-7d4a-9e1f-2b3c4d5e6f70' },
        },
        { type: 'Text', props: { id: 't1', body: 'Merhaba', hidden: true } },
        { type: 'Clubs', props: { id: 'c1' } },
      ],
    };
    expect(portfolioDataSchema.safeParse(all).success).toBe(true);
  });

  it('rejects unknown walls, unknown block types and duplicate ids', () => {
    expect(
      portfolioDataSchema.safeParse({
        ...base,
        root: { props: { ...base.root.props, wall: 'pembe' } },
      }).success,
    ).toBe(false);
    expect(
      portfolioDataSchema.safeParse({ ...base, content: [{ type: 'Video', props: { id: 'v' } }] })
        .success,
    ).toBe(false);
    expect(
      portfolioDataSchema.safeParse({
        ...base,
        content: [...base.content, { type: 'About', props: { id: 'hero' } }],
      }).success,
    ).toBe(false);
  });

  it('strips props a block does not declare, so blocks cannot smuggle copied data', () => {
    const parsed = portfolioDataSchema.parse({
      ...base,
      content: [{ type: 'Hero', props: { id: 'hero', layout: 'centered', name: 'Efsun' } }],
    });
    expect(parsed.content[0]?.props).toEqual({ id: 'hero', layout: 'centered' });
  });
});

describe('migratePortfolio', () => {
  it('validates data that is already at the current version', () => {
    const data = defaultPortfolio();
    expect(migratePortfolio(data, PORTFOLIO_SCHEMA_VERSION)).toEqual(data);
  });

  it('rejects invalid data and impossible version ranges', () => {
    expect(() => migratePortfolio({ root: {} }, PORTFOLIO_SCHEMA_VERSION)).toThrow();
    expect(() => migratePortfolio(defaultPortfolio(), PORTFOLIO_SCHEMA_VERSION + 1)).toThrow(
      RangeError,
    );
    expect(() => migratePortfolio(defaultPortfolio(), 0)).toThrow(RangeError);
  });
});

describe('signupConsentsSchema', () => {
  it('requires terms and privacy', () => {
    expect(signupConsentsSchema.safeParse({ acceptTerms: true, acceptPrivacy: true }).success).toBe(
      true,
    );
    expect(signupConsentsSchema.safeParse({ acceptTerms: true }).success).toBe(false);
    expect(
      signupConsentsSchema.safeParse({ acceptTerms: false, acceptPrivacy: true }).success,
    ).toBe(false);
    expect(signupConsentsSchema.safeParse({}).success).toBe(false);
  });

  it('requires guardian consent from minors', () => {
    const base = { acceptTerms: true, acceptPrivacy: true, isMinor: true };
    expect(signupConsentsSchema.safeParse(base).success).toBe(false);
    expect(signupConsentsSchema.safeParse({ ...base, guardianConsent: false }).success).toBe(false);
    expect(signupConsentsSchema.safeParse({ ...base, guardianConsent: true }).success).toBe(true);
  });

  it('maps declarations to consent records', () => {
    const adult = signupConsentsSchema.parse({ acceptTerms: true, acceptPrivacy: true });
    const minor = signupConsentsSchema.parse({
      acceptTerms: true,
      acceptPrivacy: true,
      isMinor: true,
      guardianConsent: true,
    });
    expect(consentTypesFor(adult)).toEqual(['terms', 'privacy']);
    expect(consentTypesFor(minor)).toEqual(['terms', 'privacy', 'guardian']);
  });
});
