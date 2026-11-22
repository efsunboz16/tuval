import { comparePositions, positionsBetween } from '@tuval/shared';
import { describe, expect, it } from 'vitest';

import { dropIndex, moveItem, planMove } from './reorder';

const positions = positionsBetween(null, null, 4);
const items = ['a', 'b', 'c', 'd'].map((id, index) => ({ id, position: positions[index]! }));
const sorted = (list: { position: string }[]) =>
  list.every((item, i) => i === 0 || comparePositions(list[i - 1]!.position, item.position) < 0);

describe('planMove', () => {
  it.each([
    [0, 3, ['b', 'c', 'd', 'a']],
    [3, 0, ['d', 'a', 'b', 'c']],
    [1, 2, ['a', 'c', 'b', 'd']],
    [2, 9, ['a', 'b', 'd', 'c']],
  ])('moves %i to %i and keeps the positions in order', (from, to, ids) => {
    const plan = planMove(items, from, to)!;
    expect(plan.items.map((item) => item.id)).toEqual(ids);
    expect(sorted(plan.items)).toBe(true);
    expect(plan.change.artworkId).toBe(items[from]!.id);
  });

  it('sends nothing when the work stays', () => {
    expect(planMove(items, 2, 2)).toBeNull();
  });
});

describe('dragging', () => {
  it('lands on the row it was moved over, within the list', () => {
    expect(dropIndex(1, 0, 72, 4)).toBe(1);
    expect(dropIndex(1, 40, 72, 4)).toBe(2);
    expect(dropIndex(1, -200, 72, 4)).toBe(0);
    expect(dropIndex(1, 900, 72, 4)).toBe(3);
  });

  it('moveItem keeps every item', () => {
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
  });
});
