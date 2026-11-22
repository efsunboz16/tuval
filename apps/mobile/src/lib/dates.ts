// Dates as the interface shows them: Turkish, in Istanbul time (CLAUDE.md, Zaman).

const dayFormat = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Istanbul',
});
const dateTimeFormat = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
});

/** "21 Kasım 2026" */
export function formatDay(iso: string): string {
  return dayFormat.format(new Date(iso));
}

/** "21 Kasım 18:30" */
export function formatDateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}

const timeFormat = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
});

/** "18:30" */
export function formatTime(iso: string): string {
  return timeFormat.format(new Date(iso));
}
