import { getRequestConfig } from 'next-intl/server';

import messages from '../messages/tr.json';

// Single locale for now, no locale prefix in URLs. Adding English later means
// resolving the locale (and loading its messages) here; components already read
// every string from messages.
export default getRequestConfig(() =>
  Promise.resolve({
    locale: 'tr',
    timeZone: 'Europe/Istanbul',
    messages,
  }),
);
