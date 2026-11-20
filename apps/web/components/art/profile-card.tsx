import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { portfolioPath } from '@/lib/paths';
import { cn } from '@/lib/utils';

interface ProfileCardProps {
  username: string;
  name: string;
  title?: string | null;
  avatarUrl?: string | null;
  /** Shown when there is no avatar: initials, as everywhere else. */
  initials: string;
  /** Main technique, e.g. "Suluboya". Hidden when absent. */
  technique?: string | null;
  /** Club name. Hidden when absent. */
  club?: string | null;
  /** Their role in the club whose members are listed, e.g. "Yönetici". Hidden when absent. */
  role?: string | null;
  className?: string;
}

function Field({
  name,
  children,
  className,
}: {
  name: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid content-start gap-0.5 px-4 py-3', className)}>
      <dt className="type-meta text-muted-foreground">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * Inventory card (DESIGN.md §5.3, Shelter Skin reference): a museum record for an
 * artist. Square avatar in a passe-partout, typed field names in mono, fields
 * ruled with cetvel lines. No handwriting, paper clips or tilted polaroids. The
 * whole card is one link to the portfolio. Paper surfaces only.
 */
export async function ProfileCard({
  username,
  name,
  title,
  avatarUrl,
  initials,
  technique,
  club,
  role,
  className,
}: ProfileCardProps) {
  const t = await getTranslations('art.profileCard');
  const footer = [
    technique ? { name: t('technique'), value: technique } : null,
    club ? { name: t('club'), value: club } : null,
    role ? { name: t('role'), value: role } : null,
  ].filter((field) => field !== null);

  return (
    <article
      data-slot="profile-card"
      className={cn(
        'relative grid border border-cetvel bg-card text-card-foreground has-[a:focus-visible]:focus-ring',
        className,
      )}
    >
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="border-r border-cetvel p-4">
          <div className="grid aspect-square place-items-center bg-gesso p-[8%]">
            {avatarUrl ? (
              // A processed 512 px WebP from our storage; the face is cropped square (allowed for avatars).
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarUrl}
                alt=""
                width={512}
                height={512}
                className="size-full object-cover"
              />
            ) : (
              <span aria-hidden className="type-h2 text-muted-foreground">
                {initials}
              </span>
            )}
          </div>
        </div>
        <dl className="grid content-start">
          <Field name={t('name')}>
            {/* The stretched link: the whole card opens the portfolio. */}
            <Link
              href={portfolioPath(username)}
              className="type-title after:absolute after:inset-0 hover:underline hover:underline-offset-4 focus-visible:shadow-none"
            >
              {name}
            </Link>
          </Field>
          {title ? (
            <Field name={t('title')} className="border-t border-cetvel">
              <span className="type-body">{title}</span>
            </Field>
          ) : null}
        </dl>
      </div>
      {footer.length > 0 ? (
        <dl className="grid grid-cols-2 border-t border-cetvel">
          {footer.map((field, index) => (
            <Field
              key={field.name}
              name={field.name}
              className={index % 2 === 1 ? 'border-l border-cetvel' : undefined}
            >
              <span className="type-label-info">{field.value}</span>
            </Field>
          ))}
        </dl>
      ) : null}
    </article>
  );
}
