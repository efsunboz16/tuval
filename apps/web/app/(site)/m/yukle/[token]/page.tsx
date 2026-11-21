import { BRAND, uploadSessionTokenSchema } from '@tuval/shared';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { Button } from '@/components/ui/button';
import { AppDownload } from '@/components/upload/app-download';
import { DeviceSwitch } from '@/components/upload/device-switch';
import { isMobileUserAgent } from '@/lib/device';

/** The link carries a session's token: never indexed, nothing in Referer (next.config.ts). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('uploadFallback');
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

/**
 * Where the QR code leads when the app does not open it (ROADMAP 7.3, ARCHITECTURE.md §8.2).
 * On a phone: what this is, a button to the app by its own scheme, where the app comes
 * from. On a computer: read the code with the phone instead. The token is not sent to the
 * API from here: claiming it is the signed-in app's step, and the token alone grants nothing.
 */
export default async function UploadFallbackPage({ params }: PageProps<'/m/yukle/[token]'>) {
  const { token } = await params;
  if (!uploadSessionTokenSchema.safeParse(token).success) notFound();
  const t = await getTranslations('uploadFallback');
  const agent = (await headers()).get('user-agent') ?? '';
  const appLink = `${BRAND.appScheme}://m/yukle/${token}`;

  return (
    <div className="mx-auto grid w-full max-w-xl content-start gap-8 px-(--page-margin) py-12 lg:py-16">
      <section
        data-slot="upload-fallback"
        aria-labelledby="upload-fallback-title"
        className="grid justify-items-start gap-6 border border-cetvel bg-card p-6 sm:p-8"
      >
        <p className="type-meta text-muted-foreground">{t('eyebrow')}</p>
        <DeviceSwitch
          serverGuess={isMobileUserAgent(agent) ? 'phone' : 'computer'}
          phone={
            <div className="grid w-full justify-items-start gap-6">
              <h1 id="upload-fallback-title" className="type-h2 text-balance">
                {t('phone.title', { brand: BRAND.name })}
              </h1>
              <p className="type-body">{t('phone.lead')}</p>
              <div className="grid justify-items-start gap-2">
                <Button asChild size="lg">
                  <a href={appLink}>{t('phone.openInApp')}</a>
                </Button>
                <p className="type-label-info text-muted-foreground">{t('phone.notInstalled')}</p>
              </div>
              <div className="w-full">
                <AppDownload />
              </div>
            </div>
          }
          computer={
            <div className="grid justify-items-start gap-6">
              <h1 id="upload-fallback-title" className="type-h2 text-balance">
                {t('computer.title')}
              </h1>
              <p className="type-body">{t('computer.lead', { brand: BRAND.name })}</p>
              <Button asChild variant="outline">
                <Link href="/panel/eserler">{t('computer.panel')}</Link>
              </Button>
            </div>
          }
        />
      </section>
    </div>
  );
}
