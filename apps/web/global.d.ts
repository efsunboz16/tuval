import type messages from './messages/tr.json';

// Makes translation keys type-checked: a typo in t('...') fails typecheck.
declare module 'next-intl' {
  interface AppConfig {
    Locale: 'tr';
    Messages: typeof messages;
  }
}
