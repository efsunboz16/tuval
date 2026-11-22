import { describe, expect, it } from 'vitest';

import { formatDateInput, parseDateInput } from './date-input';

describe('formatDateInput', () => {
  it('shows Istanbul time', () => {
    expect(formatDateInput('2026-11-22T15:30:00.000Z')).toBe('22.11.2026 18:30');
    expect(formatDateInput('2026-12-31T22:05:00.000Z')).toBe('01.01.2027 01:05');
  });

  it('is empty for no date', () => {
    expect(formatDateInput(null)).toBe('');
  });
});

describe('parseDateInput', () => {
  it('reads a typed Istanbul time', () => {
    expect(parseDateInput('22.11.2026 18:30')).toBe('2026-11-22T15:30:00.000Z');
    expect(parseDateInput(' 1.2.2027 9.05 ')).toBe('2027-02-01T06:05:00.000Z');
  });

  it('takes the default time for a day alone', () => {
    expect(parseDateInput('29.11.2026')).toBe('2026-11-28T21:00:00.000Z');
    expect(parseDateInput('29.11.2026', '23:59')).toBe('2026-11-29T20:59:00.000Z');
  });

  it('round-trips with formatDateInput', () => {
    const iso = '2026-11-29T13:15:00.000Z';
    expect(parseDateInput(formatDateInput(iso))).toBe(iso);
  });

  it('refuses what is not a date', () => {
    expect(parseDateInput('')).toBeNull();
    expect(parseDateInput('yarın')).toBeNull();
    expect(parseDateInput('31.02.2027')).toBeNull();
    expect(parseDateInput('10.13.2026')).toBeNull();
    expect(parseDateInput('10.10.2026 24:00')).toBeNull();
  });
});
