// Moving one work in the portfolio order (ROADMAP 8.6), as the web's panel does: the list
// is reordered locally and only the moved work gets a new fractional position, between
// its new neighbours (packages/shared/src/position.ts).
import { positionBetween } from '@tuval/shared';

export function moveItem<Item>(items: readonly Item[], from: number, to: number): Item[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}

/** The new position of the item now at `index` of the reordered list. */
export function positionAt(items: readonly { position: string }[], index: number): string {
  return positionBetween(items[index - 1]?.position ?? null, items[index + 1]?.position ?? null);
}

/**
 * The move as the API takes it, with the list as it will be shown; null when the item
 * did not move.
 */
export function planMove<Item extends { id: string; position: string }>(
  items: readonly Item[],
  from: number,
  to: number,
): { items: Item[]; change: { artworkId: string; position: string } } | null {
  const target = Math.max(0, Math.min(to, items.length - 1));
  if (target === from || !items[from]) return null;
  const moved = moveItem(items, from, target);
  const position = positionAt(moved, target);
  const updated = moved.map((item, index) => (index === target ? { ...item, position } : item));
  return { items: updated, change: { artworkId: items[from].id, position } };
}

/** The row a dragged row lands on: its start index plus the rows it was moved over. */
export function dropIndex(from: number, dy: number, rowHeight: number, count: number): number {
  return Math.max(0, Math.min(count - 1, from + Math.round(dy / rowHeight)));
}
