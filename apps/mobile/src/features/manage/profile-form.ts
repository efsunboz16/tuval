// The profile form (ROADMAP 8.6): fields as typed, turned into the PATCH /me/profile body
// with the shared schema, the same rules as the web's /panel/profil.
import { updateProfileSchema, type OwnProfile, type UpdateProfileInput } from '@tuval/shared';

export interface ProfileValues {
  firstName: string;
  lastName: string;
  title: string;
  bio: string;
  city: string;
  school: string;
  links: { label: string; url: string }[];
}

export type ProfileField =
  | 'firstName'
  | 'lastName'
  | 'title'
  | 'bio'
  | 'city'
  | 'school'
  | `links.${number}.label`
  | `links.${number}.url`;

export function profileValuesOf(profile: OwnProfile): ProfileValues {
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    title: profile.title ?? '',
    bio: profile.bio ?? '',
    city: profile.city ?? '',
    school: profile.school ?? '',
    links: profile.links.map((link) => ({ ...link })),
  };
}

export type ProfileCheck =
  { ok: true; body: UpdateProfileInput } | { ok: false; fields: ReadonlySet<ProfileField> };

/** The body to send, or the fields to fix. A link with both fields empty is dropped. */
export function checkProfile(values: ProfileValues): ProfileCheck {
  const links = values.links
    .map((link) => ({ label: link.label.trim(), url: link.url.trim() }))
    .filter((link) => link.label !== '' || link.url !== '');
  const parsed = updateProfileSchema.safeParse({ ...values, links });
  if (parsed.success) return { ok: true, body: parsed.data };
  const fields = new Set<ProfileField>();
  for (const issue of parsed.error.issues) {
    const [first, index, key] = issue.path;
    if (first === 'links' && typeof index === 'number' && (key === 'label' || key === 'url')) {
      fields.add(`links.${index}.${key}`);
    } else if (typeof first === 'string' && first !== 'links') {
      fields.add(first as ProfileField);
    }
  }
  return { ok: false, fields };
}
