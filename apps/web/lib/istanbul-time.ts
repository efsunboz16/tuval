/**
 * Date and time fields (`<input type="datetime-local">`) in Istanbul time, the time the
 * interface speaks (CLAUDE.md), whatever the browser's own zone. Türkiye has kept UTC+3
 * all year since 2016, so the offset is fixed.
 */
const OFFSET = '+03:00';
const OFFSET_MS = 3 * 60 * 60 * 1000;

/** "2026-06-09T18:30" in Istanbul → an ISO instant; null for an empty or broken value. */
export function istanbulInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00${OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** An ISO instant → the field's value in Istanbul time. */
export function isoToIstanbulInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 16);
}
