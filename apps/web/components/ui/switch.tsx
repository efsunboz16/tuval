'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';
import { Switch as SwitchPrimitive } from 'radix-ui';

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        // Track: payne when on, field grey (3:1) when off. The thumb takes the page colour.
        'peer relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-transparent transition-colors duration-(--duration-quick) ease-standard outline-none after:absolute after:-inset-x-2 after:-inset-y-2 focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive data-checked:bg-primary data-unchecked:bg-input',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-5 translate-x-0.5 rounded-full bg-background transition-transform duration-(--duration-quick) ease-standard data-checked:translate-x-5"
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
