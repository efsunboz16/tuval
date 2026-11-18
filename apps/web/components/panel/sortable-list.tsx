'use client';

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDownIcon, ArrowUpIcon, GripVerticalIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * A vertical list the owner puts in order (ROADMAP 4.8). Two ways to move a row, both
 * reporting `onMove(from, to)`:
 * - dragging the handle (dnd-kit; the handle also answers Space + arrow keys), and
 * - the "up" / "down" buttons, a single-pointer alternative to dragging (WCAG 2.5.7).
 * The parent owns the order and saves it; this only reports moves.
 */

interface SortableListProps<Item> {
  items: readonly Item[];
  getId: (item: Item) => string;
  /** What a row is called in buttons and announcements ("Kıyıda Sabah"). */
  getLabel: (item: Item) => string;
  onMove: (from: number, to: number) => void;
  renderItem: (item: Item, index: number) => ReactNode;
  disabled?: boolean;
  /** Names the list for assistive technology. */
  label: string;
}

export function SortableList<Item>({
  items,
  getId,
  getLabel,
  onMove,
  renderItem,
  disabled = false,
  label,
}: SortableListProps<Item>) {
  const t = useTranslations('sortable');
  const instructionsId = useId();
  // dnd-kit numbers its describedby ids with a module counter, which differs between the
  // server render and the browser; a React id keeps them the same (no hydration mismatch).
  const contextId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = items.map(getId);
  const labelOf = (id: UniqueIdentifier) => {
    const index = ids.indexOf(String(id));
    const item = items[index];
    return item === undefined ? '' : getLabel(item);
  };
  const placeOf = (id: UniqueIdentifier | undefined) =>
    id === undefined ? 0 : ids.indexOf(String(id)) + 1;

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('announce.start', { label: labelOf(active.id), place: placeOf(active.id) }),
    onDragOver: ({ active, over }) =>
      over ? t('announce.over', { label: labelOf(active.id), place: placeOf(over.id) }) : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? t('announce.end', { label: labelOf(active.id), place: placeOf(over.id) })
        : t('announce.cancel', { label: labelOf(active.id) }),
    onDragCancel: ({ active }) => t('announce.cancel', { label: labelOf(active.id) }),
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from >= 0 && to >= 0) onMove(from, to);
  }

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('instructions') },
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy} disabled={disabled}>
        <p id={instructionsId} className="sr-only">
          {t('hint')}
        </p>
        <ol aria-label={label} aria-describedby={instructionsId} className="grid border-t">
          {items.map((item, index) => (
            <SortableRow
              key={getId(item)}
              id={getId(item)}
              label={getLabel(item)}
              first={index === 0}
              last={index === items.length - 1}
              disabled={disabled}
              onMoveUp={() => onMove(index, index - 1)}
              onMoveDown={() => onMove(index, index + 1)}
            >
              {renderItem(item, index)}
            </SortableRow>
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function SortableRow({
  id,
  label,
  first,
  last,
  disabled,
  onMoveUp,
  onMoveDown,
  children,
}: {
  id: string;
  label: string;
  first: boolean;
  last: boolean;
  disabled: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  children: ReactNode;
}) {
  const t = useTranslations('sortable');
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });

  return (
    <li
      ref={setNodeRef}
      data-slot="sortable-row"
      data-dragging={isDragging || undefined}
      className={cn(
        'relative flex items-center gap-2 border-b bg-background py-3',
        isDragging && 'z-10 shadow-lg',
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-muted-foreground hover:text-foreground focus-visible:focus-ring active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50"
        {...attributes}
        {...listeners}
        aria-roledescription={t('roleDescription')}
        aria-label={t('handle', { label })}
        disabled={disabled}
      >
        <GripVerticalIcon aria-hidden="true" className="size-5" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
      {/* Stacked on phones, so a row fits in 360px. */}
      <div className="flex shrink-0 flex-col sm:flex-row sm:gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('moveUp', { label })}
          disabled={disabled || first}
          onClick={onMoveUp}
        >
          <ArrowUpIcon aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('moveDown', { label })}
          disabled={disabled || last}
          onClick={onMoveDown}
        >
          <ArrowDownIcon aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}

/** Moves one entry of a list from `from` to `to`, leaving the original untouched. */
export function moveItem<Item>(items: readonly Item[], from: number, to: number): Item[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  if (moved === undefined) return next;
  next.splice(Math.max(0, Math.min(to, next.length)), 0, moved);
  return next;
}
