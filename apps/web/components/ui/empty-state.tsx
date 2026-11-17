import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Empty state (DESIGN.md §6): one sentence and at most one action, centred,
 * e.g. "Henüz eser yok. İlk eserini telefonundan ekle." + [Eser ekle].
 */
function EmptyState({
  children,
  action,
  className,
}: {
  /** The sentence. Says what is missing and what to do. */
  children: ReactNode;
  /** A single Button (or link styled as one). */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn('flex flex-col items-center gap-6 px-6 py-16 text-center', className)}
    >
      <p className="type-body max-w-[46ch] text-pretty">{children}</p>
      {action}
    </div>
  );
}

export { EmptyState };
