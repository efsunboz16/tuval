// Dates typed on the phone for posts and competitions (ROADMAP 8.7), in Istanbul time
// (CLAUDE.md, Zaman) as "22.11.2026 18:30". Turkey keeps UTC+3 all year, so the offset is
// fixed. A typed field needs no native date picker, and no new build.

const OFFSET_HOURS = 3;
const PATTERN = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2})[.:](\d{2}))?\s*$/;

const pad = (value: number) => String(value).padStart(2, '0');

/** "22.11.2026 18:30" for an ISO time; "" for null. */
export function formatDateInput(iso: string | null): string {
  if (!iso) return '';
  const local = new Date(new Date(iso).getTime() + OFFSET_HOURS * 3_600_000);
  return `${pad(local.getUTCDate())}.${pad(local.getUTCMonth() + 1)}.${local.getUTCFullYear()} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`;
}

/**
 * The ISO time of "22.11.2026 18:30" (a day alone is 00:00, or `defaultTime`); null for
 * text that is not a real date and time.
 */
export function parseDateInput(text: string, defaultTime = '00:00'): string | null {
  const match = PATTERN.exec(text);
  if (!match) return null;
  const [, day, month, year, hour, minute] = match;
  const [fallbackHour = '0', fallbackMinute = '0'] = defaultTime.split(':');
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  const h = Number(hour ?? fallbackHour);
  const min = Number(minute ?? fallbackMinute);
  if (m < 1 || m > 12 || d < 1 || h > 23 || min > 59) return null;
  const utc = Date.UTC(y, m - 1, d, h - OFFSET_HOURS, min);
  // 31.02 rolls over into March: not a real day.
  const check = new Date(utc + OFFSET_HOURS * 3_600_000);
  if (check.getUTCDate() !== d || check.getUTCMonth() !== m - 1) return null;
  return new Date(utc).toISOString();
}
