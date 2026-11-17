'use client';

import type * as React from 'react';
import { CircleCheckIcon, InfoIcon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

/**
 * Toasts name the action that happened: "Yayınla" → "Yayınlandı" (DESIGN.md §6).
 * Payne surface with titanyum text; no shadow, no loading spinner. Call with
 * `toast('Yayınlandı')` from `sonner`.
 */
function Toaster(props: ToasterProps) {
  const t = useTranslations('ui');

  return (
    <Sonner
      // Colours come from the CSS variables below, so they follow .dark on their own.
      theme="light"
      containerAriaLabel={t('notifications')}
      position="bottom-center"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
      }}
      style={
        {
          fontFamily: 'var(--font-sans)',
          '--normal-bg': 'var(--primary)',
          '--normal-text': 'var(--primary-foreground)',
          '--normal-border': 'var(--primary)',
          '--border-radius': 'var(--radius)',
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: 'type-label !shadow-none',
          description: 'type-label-info',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
