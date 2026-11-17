import { getTranslations } from 'next-intl/server';

import type { BlockProps, PortfolioContext } from './types';

/**
 * The text blocks. Each renders the inside of one cell of the ruled grid
 * (portfolio-view.tsx draws the grid); empty ones are dropped before that.
 */

export async function AboutBlock({ context }: { context: PortfolioContext }) {
  const t = await getTranslations('portfolio');
  const { bio, school } = context.profile;
  return (
    <>
      <h2 className="type-label text-muted-foreground">{t('about')}</h2>
      {bio ? <p className="type-prose max-w-[72ch] whitespace-pre-line">{bio}</p> : null}
      {school ? <p className="type-body text-muted-foreground">{school}</p> : null}
    </>
  );
}

export function TextBlock({ props }: { props: BlockProps<'Text'> }) {
  return <p className="type-prose max-w-[72ch] whitespace-pre-line">{props.body}</p>;
}

export async function ContactBlock({ context }: { context: PortfolioContext }) {
  const t = await getTranslations('portfolio');
  return (
    <>
      <h2 className="type-label text-muted-foreground">{t('contact')}</h2>
      <ul className="grid gap-2">
        {context.profile.links.map((link) => (
          <li key={link.url}>
            <a
              href={link.url}
              rel="noopener noreferrer me"
              target="_blank"
              className="type-body underline underline-offset-4"
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
