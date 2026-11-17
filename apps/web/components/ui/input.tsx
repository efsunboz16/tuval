import * as React from 'react';
import { cn } from '@/lib/utils';

/** Shared look of text fields: 3:1 boundary (`girdi`), 16px text so iOS does not zoom. */
export const fieldClassName =
  'w-full min-w-0 rounded-control border border-input bg-background px-3 type-body text-foreground transition-colors duration-(--duration-quick) ease-standard outline-none placeholder:text-muted-foreground focus-visible:focus-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60 aria-invalid:border-destructive';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldClassName,
        'h-10 file:mr-3 file:inline-flex file:h-full file:border-0 file:bg-transparent file:type-label file:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
