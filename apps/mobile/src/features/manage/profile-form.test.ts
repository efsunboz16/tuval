import { describe, expect, it } from 'vitest';

import { checkProfile, type ProfileValues } from './profile-form';

const values: ProfileValues = {
  firstName: 'Deniz',
  lastName: 'Kaya',
  title: '',
  bio: 'Suluboya',
  city: '',
  school: '',
  links: [],
};

describe('checkProfile', () => {
  it('sends empty optional fields as cleared', () => {
    const result = checkProfile(values);
    expect(result).toMatchObject({
      ok: true,
      body: { firstName: 'Deniz', title: null, city: null },
    });
  });

  it('drops empty links and keeps complete ones', () => {
    const result = checkProfile({
      ...values,
      links: [
        { label: '', url: ' ' },
        { label: 'Site', url: 'https://ornek.com' },
      ],
    });
    expect(result).toMatchObject({
      ok: true,
      body: { links: [{ label: 'Site', url: 'https://ornek.com' }] },
    });
  });

  it('names the fields to fix', () => {
    const result = checkProfile({
      ...values,
      firstName: ' ',
      bio: 'x'.repeat(601),
      links: [{ label: 'Site', url: 'http://ornek.com' }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect([...result.fields].sort()).toEqual(['bio', 'firstName', 'links.0.url']);
    }
  });
});
