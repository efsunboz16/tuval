'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

const MINUTE = 60_000;

function parts(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  return {
    days: Math.floor(minutes / (24 * 60)),
    hours: Math.floor((minutes % (24 * 60)) / 60),
    minutes: minutes % 60,
  };
}

/**
 * Time left until the deadline, in days, hours and minutes (no seconds: nothing ticks
 * every second, DESIGN.md §7). Updated once a minute; the server's text stands until the
 * page is interactive. When it runs out, the page is asked again by the reader.
 */
export function Countdown({ until, serverNow }: { until: string; serverNow: number }) {
  const t = useTranslations('competitions.page');
  const target = new Date(until).getTime();
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, MINUTE / 2);
    return () => window.clearInterval(timer);
  }, []);

  const left = parts(target - now);
  const text = [
    left.days > 0 ? t('days', { count: left.days }) : null,
    left.days > 0 || left.hours > 0 ? t('hours', { count: left.hours }) : null,
    t('minutes', { count: left.minutes }),
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <p data-slot="countdown" className="grid gap-1">
      <span className="type-meta text-muted-foreground">{t('remaining')}</span>
      <span className="type-h3 tabular-nums">{text}</span>
    </p>
  );
}
