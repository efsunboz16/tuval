import './globals.css';

import { BRAND } from '@tuval/shared';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { AddArtworkProvider } from '@/components/upload/add-artwork-dialog';
import { Toaster } from '@/components/ui/sonner';
import { SITE_URL } from '@/lib/site';

import { fontVariables } from './fonts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');

  return {
    // Relative canonical and share-card URLs resolve against the public address.
    metadataBase: SITE_URL,
    title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
    description: t('description'),
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();

  return (
    // The home page's inline script marks <html data-hang> before React hydrates
    // (components/home/hang-moment.tsx); this only covers <html>'s own attributes.
    <html lang={locale} className={fontVariables} suppressHydrationWarning>
      <body className="type-body min-h-dvh antialiased">
        <NextIntlClientProvider>
          <AddArtworkProvider>{children}</AddArtworkProvider>
          <Toaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
