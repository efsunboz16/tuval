import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { JoinCodeForm } from '@/components/live-events/join-code-form';
import { Button } from '@/components/ui/button';
import { LIVE_EVENT_CODE_PATH } from '@/lib/live-event-paths';
import { signInPathFor } from '@/lib/paths';
import { getSession } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('liveEvents.code');
  return { title: t('title'), robots: { index: false } };
}

/**
 * Joining with the code on the stage (ROADMAP 11.1, EVENTS.md §3): six digits, typed on a
 * phone. Joining needs an account (the work goes to one's portfolio), so visitors sign
 * in first and come back here.
 */
export default async function LiveEventCodePage({ searchParams }: PageProps<'/etkinlikler/katil'>) {
  const t = await getTranslations('liveEvents.code');
  const me = await getSession();
  const kod = (await searchParams).kod;
  const initial = typeof kod === 'string' ? kod.replace(/\D/g, '').slice(0, 6) : '';
  return (
    <div className="mx-auto grid w-full max-w-xl grid-cols-[minmax(0,1fr)] content-start gap-8 px-(--page-margin) py-10 lg:py-16">
      <div className="grid gap-3">
        <h1 className="type-h1">{t('title')}</h1>
        <p className="type-body text-muted-foreground">{t('intro')}</p>
      </div>
      {me ? (
        <JoinCodeForm initialCode={initial} />
      ) : (
        <div className="grid justify-items-start gap-3">
          <p className="type-body">{t('signIn')}</p>
          <Button asChild>
            <Link href={signInPathFor(LIVE_EVENT_CODE_PATH)}>{t('submit')}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
