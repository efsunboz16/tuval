/** Two-letter fallback for a missing avatar, uppercased the Turkish way (i → İ). */
export function initialsOf(firstName: string, lastName: string): string {
  const first = Array.from(firstName)[0] ?? '';
  const last = Array.from(lastName)[0] ?? '';
  return `${first}${last}`.toLocaleUpperCase('tr-TR') || '?';
}
